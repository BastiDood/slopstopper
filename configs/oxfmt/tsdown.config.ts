import { defineConfig } from 'tsdown';

export default defineConfig({
	entry: ['src/*.ts', 'src/*/index.ts'],
	dts: { generator: 'tsrs' },
});
