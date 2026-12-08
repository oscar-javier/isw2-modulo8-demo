# Módulo 8 · DevOps, CI/CD, Contenedores y Observabilidad

Proyecto demostrativo autocontenido en un único archivo (`index.js`) con:
- **DevOps (Ciclo infinito):** Flujo versionado con ramas, PRs, validación automática y monitoreo.
- **CI/CD (`.github/workflows/ci.yml`):** Pipeline en GitHub Actions que corre pruebas unitarias, E2E HTTP y construye la imagen Docker.
- **Contenedores (`Dockerfile`):** Imagen liviana `node:20-alpine` reproducible en dev, CI y producción (PaaS/CaaS).
- **QA y Observabilidad (`index.js`):** Pruebas con `node:test`, logs estructurados en JSON, métricas `p95` y endpoint `/health`.

- Pipeline y Branch Protection verificados.
