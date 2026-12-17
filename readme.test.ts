import { glob, readFile } from 'node:fs/promises';

import { expect, test } from 'vitest';

const readmes = glob('**/README.md', { exclude: ['**/node_modules', '**/.git', '**/dist'] });

for await (const path of readmes) {
	test(`${path} stays within its own directory`, async () => {
		expect(await readFile(path, 'utf8')).not.toMatch(/\.\.[/\\]/u);
	});
}
