const http = require('node:http');
const crypto = require('node:crypto');

// ============================================================================
// 1. LÓGICA DE NEGOCIO (Pura y determinista para QA Unitario)
// ============================================================================
function calcularTotalPedido(items, aplicaEnvioGratis = false) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('El pedido debe tener al menos un producto');
  }
  const subtotal = items.reduce((acc, item) => {
    if (item.precio < 0 || item.cantidad <= 0) {
      throw new Error('Precio o cantidad inválidos');
    }
    return acc + item.precio * item.cantidad;
  }, 0);

  const envio = aplicaEnvioGratis || subtotal >= 1000 ? 0 : 80;
  return { subtotal, envio, total: subtotal + envio };
}

// ============================================================================
// 2. OBSERVABILIDAD: Logs estructurados (JSON), Métricas y Salud (Alertas)
// ============================================================================
const metrics = {
  totalRequests: 0,
  errorCount: 0,
  latenciesMs: []
};

function logJSON(level, event, data = {}) {
  console.log(JSON.stringify({
    timestamp: new Date().toISOString(),
    level,
    service: 'modulo8-devops-demo',
    event,
    ...data
  }));
}

function calcularP95(valores) {
  if (valores.length === 0) return 0;
  const ordenados = [...valores].sort((a, b) => a - b);
  const idx = Math.ceil(ordenados.length * 0.95) - 1;
  return Number(ordenados[Math.max(0, idx)].toFixed(2));
}

// ============================================================================
// 3. SERVIDOR HTTP (UI + API + Endpoint de Healthcheck)
// ============================================================================
const server = http.createServer((req, res) => {
  const inicio = performance.now();
  const requestId = crypto.randomUUID();
  metrics.totalRequests += 1;

  const finalizar = (statusCode, contentType, body) => {
    const durationMs = Number((performance.now() - inicio).toFixed(2));
    metrics.latenciesMs.push(durationMs);
    if (statusCode >= 500) metrics.errorCount += 1;

    logJSON(statusCode >= 500 ? 'error' : 'info', 'http_request', {
      requestId,
      method: req.method,
      url: req.url,
      statusCode,
      duration_ms: durationMs
    });

    res.writeHead(statusCode, { 'Content-Type': contentType });
    res.end(body);
  };

  if (req.method === 'GET' && req.url === '/') {
    const html = `<!DOCTYPE html>
<html lang="es">
<head><meta charset="UTF-8"><title>Demo DevOps · Módulo 8</title></head>
<body>
  <h1>Sistema de Pedidos · DevOps & CI/CD</h1>
  <p id="estado">Servicio operativo en contenedor y validado por GitHub Actions.</p>
</body>
</html>`;
    return finalizar(200, 'text/html; charset=utf-8', html);
  }

  if (req.method === 'POST' && req.url === '/api/pedido') {
    let raw = '';
    req.on('data', chunk => { raw += chunk; });
    req.on('end', () => {
      try {
        const { items, envioGratis } = JSON.parse(raw || '{}');
        const resultado = calcularTotalPedido(items, envioGratis);
        return finalizar(201, 'application/json', JSON.stringify({ ok: true, requestId, ...resultado }));
      } catch (err) {
        return finalizar(400, 'application/json', JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return;
  }

  if (req.method === 'GET' && req.url === '/health') {
    const errorRate = metrics.totalRequests === 0
      ? 0
      : Number(((metrics.errorCount / metrics.totalRequests) * 100).toFixed(2));

    const payload = {
      status: errorRate > 5 ? 'degraded' : 'healthy',
      metrics: {
        totalRequests: metrics.totalRequests,
        errorCount: metrics.errorCount,
        errorRatePercent: errorRate,
        latencyP95Ms: calcularP95(metrics.latenciesMs)
      }
    };
    return finalizar(payload.status === 'healthy' ? 200 : 503, 'application/json', JSON.stringify(payload));
  }

  return finalizar(404, 'application/json', JSON.stringify({ ok: false, error: 'Ruta no encontrada' }));
});

// ============================================================================
// 4. EJECUCIÓN NORMAL vs. SUITE QA AUTOMATIZADO (Unitario + E2E HTTP)
// ============================================================================
if (!process.env.NODE_TEST_CONTEXT) {
  const PORT = process.env.PORT || 3000;
  server.listen(PORT, () => {
    logJSON('info', 'server_listening', { port: PORT });
  });
} else {
  const { describe, test, before, after } = require('node:test');
  const assert = require('node:assert/strict');

  describe('QA Unitario · Reglas de negocio de pedidos', () => {
    test('suma subtotal y cobra L. 80 de envío en compras menores a L. 1000', () => {
      const res = calcularTotalPedido([{ precio: 350, cantidad: 2 }]);
      assert.deepStrictEqual(res, { subtotal: 700, envio: 80, total: 780 });
    });

    test('aplica envío gratis automáticamente cuando el subtotal es >= L. 1000', () => {
      const res = calcularTotalPedido([{ precio: 500, cantidad: 2 }]);
      assert.deepStrictEqual(res, { subtotal: 1000, envio: 0, total: 1000 });
    });

    test('rechaza pedidos vacíos lanzando error controlado', () => {
      assert.throws(() => calcularTotalPedido([]), /al menos un producto/);
    });
  });

  describe('QA E2E & Observabilidad · Flujo HTTP completo', () => {
    let baseUrl = '';

    before(async () => {
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      baseUrl = `http://127.0.0.1:${server.address().port}`;
    });

    after(() => {
      server.close();
    });

    test('GET / responde HTML visible para el usuario', async () => {
      const res = await fetch(`${baseUrl}/`);
      const html = await res.text();
      assert.strictEqual(res.status, 200);
      assert.match(html, /Sistema de Pedidos/);
    });

    test('POST /api/pedido procesa orden end-to-end y devuelve 201', async () => {
      const res = await fetch(`${baseUrl}/api/pedido`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: [{ precio: 400, cantidad: 1 }] })
      });
      const body = await res.json();
      assert.strictEqual(res.status, 201);
      assert.strictEqual(body.total, 480);
    });

    test('GET /health expone métricas agregadas y estado healthy para alertas', async () => {
      const res = await fetch(`${baseUrl}/health`);
      const body = await res.json();
      assert.strictEqual(res.status, 200);
      assert.strictEqual(body.status, 'healthy');
      assert.ok(body.metrics.totalRequests >= 2);
      assert.strictEqual(typeof body.metrics.latencyP95Ms, 'number');
    });
  });
}
