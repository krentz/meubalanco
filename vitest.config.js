// Testes unitários: lógica pura em js/lib/**. Sem rede, sem Firebase, sem emulador.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.js'],
    environment: 'node',
    globals: false,
    reporters: ['default'],
  },
});
