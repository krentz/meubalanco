// Testes que precisam do Firestore Emulator: Security Rules e núcleo do webhook.
// Rodados por `npm run test:emu`, que sobe o emulador antes (firebase emulators:exec).
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/emu/**/*.test.js'],
    environment: 'node',
    globals: false,
    // Rules e webhook compartilham o mesmo emulador: rodar em série evita
    // que um teste limpe os dados do outro.
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 20000,
  },
});
