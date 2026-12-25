import { eslintRule, SVELTE_RULE_TESTER } from '#testing/eslint-rule-tester.ts';
import { OXLINT_RULE_TESTER } from '#testing/oxlint-rule-tester.ts';

import { NO_ASSEMBLED_CLASS_NAMES } from './index.ts';

const TSX = { languageOptions: { parserOptions: { lang: 'tsx' } } } as const;
const ERRORS = [{ messageId: 'assembled' }];

OXLINT_RULE_TESTER.run('no-assembled-class-names', NO_ASSEMBLED_CLASS_NAMES, {
	valid: [
		{ ...TSX, code: '<p class="a" />' },
		{ ...TSX, code: '<p class={cn("a", open ? "b" : "c", className)} />' },
		{ ...TSX, code: `<p title={\`a \${b}\`} />` },
		{ ...TSX, code: `<p classification={\`a \${b}\`} subclass={\`a \${b}\`} />` },
		// The test of a condition supplies no class name.
		{
			...TSX,
			code: `const key = \`a \${b}\`; <p class={cn({ a: key === name }, key === name ? "b" : "c")} />`,
		},
		{ ...TSX, code: `const classes = \`a \${b}\`; <p title={classes} />` },
		{ ...TSX, code: 'const classes = "a"; <p class={classes} />' },
		{ ...TSX, code: `let classes = \`a \${b}\`; classes = "a"; <p class={classes} />` },
	],
	invalid: [
		{ ...TSX, code: `<p class={\`a \${b}\`} />`, errors: ERRORS },
		{ ...TSX, code: '<p className={"a" + b} />', errors: ERRORS },
		{ ...TSX, code: '<p class={["a", b].join(" ")} />', errors: ERRORS },
		{ ...TSX, code: '<p class={"a".concat(b)} />', errors: ERRORS },
		{ ...TSX, code: `<p class={cn("a", open ? \`b-\${c}\` : null)} />`, errors: ERRORS },
		{ ...TSX, code: `<p class={cn({ [\`a-\${b}\`]: open })} />`, errors: ERRORS },
		{ ...TSX, code: `<p class={open && \`b-\${c}\`} />`, errors: ERRORS },
		{
			...TSX,
			code: `<NavLink className={({ isActive }) => \`a \${isActive}\`} />`,
			errors: ERRORS,
		},
		// Other attributes that hold class names.
		{ ...TSX, code: `<Menu inputClass={\`a \${b}\`} />`, errors: ERRORS },
		{ ...TSX, code: `<Menu containerClassName={\`a \${b}\`} />`, errors: ERRORS },
		{ ...TSX, code: `<Menu enter-active-class={\`a \${b}\`} />`, errors: ERRORS },
		{ ...TSX, code: `<Menu classNames={{ root: \`a \${b}\` }} />`, errors: ERRORS },
		// Constants in the same file.
		{ ...TSX, code: `const classes = \`a \${b}\`; <p class={classes} />`, errors: ERRORS },
		{ ...TSX, code: `const a = \`a \${b}\`; const c = cn(a); <p class={c} />`, errors: ERRORS },
		{
			...TSX,
			code: `const classFor = tone => \`a-\${tone}\`; <p class={classFor(t)} />`,
			errors: ERRORS,
		},
		{
			...TSX,
			code: `const pill = tv({ base: \`a \${B}\` }); <p class={pill({ tone })} />`,
			errors: ERRORS,
		},
		{
			...TSX,
			code: `const c = \`a \${b}\`; <><p class={c} /><b class={c} /></>`,
			errors: ERRORS,
		},
	],
});

SVELTE_RULE_TESTER.run('no-assembled-class-names', eslintRule(NO_ASSEMBLED_CLASS_NAMES), {
	valid: [
		{ filename: 'a.svelte', code: '<p class="a" title="a {b}" class:c={d}>x</p>' },
		{ filename: 'a.svelte', code: '<p class={cn("a", b)}>x</p><p class="{b}">x</p>' },
	],
	invalid: [
		{ filename: 'a.svelte', code: '<p class="a {b}">x</p>', errors: ERRORS },
		{ filename: 'a.svelte', code: `<p class={\`a \${b}\`}>x</p>`, errors: ERRORS },
		{
			filename: 'a.svelte',
			code: `<script lang="ts">const c = $derived(\`a \${b}\`);</script><Menu inputClass={c} />`,
			errors: ERRORS,
		},
	],
});
