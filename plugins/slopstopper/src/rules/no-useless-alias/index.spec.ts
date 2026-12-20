import { eslintRule, UNTYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';
import { OXLINT_RULE_TESTER } from '#testing/oxlint-rule-tester.ts';

import { NO_USELESS_ALIAS } from './index.ts';

OXLINT_RULE_TESTER.run('no-useless-alias', NO_USELESS_ALIAS, {
	valid: [
		'function f(){const saved=source;const source=read();return saved;}',
		'function f(source){const saved=source;return ()=>{const source=read();return [source,saved];};}',
		'function f(current: string){const saved=current; current=next(); return saved;}',
		'let value=0; const before=value; bump(); use(before); function bump(){value++}',
		'import { value } from "live"; const snapshot=value; use(snapshot);',
		'function f(input: Private){const output: Public=input; return output;}',
		'const input=read(); export const output=input;',
		'const input=read(); const output=input; export {output as result};',
		'const input=read(); const output=input; export default output;',
		'function f(x){ const copy=x; use(copy); return (x)=>copy+x; }',
		'function f(x){ const copy=x; type Result=typeof copy; return copy; }',
		'function f(x){const copy=x; eval("use(copy)"); return copy;}',
		'function f(x){const copy=x.field; return copy;}',
		'function f(x){const copy=x as Public; return copy;}',
		'function f(x){let copy=x; copy++; return copy;}',
		'function f(x){const copy=x;}',
		'function f(){const copy=globalValue; return copy;}',
		'function f(x){use(copy);const copy=x;}',
		'function f(){const copy=x; var x=read();return copy;}',
	],
	invalid: [
		{
			code: 'function f(value){const result=value; return result;}',
			errors: [{ messageId: 'alias', data: { alias: 'result', source: 'value' } }],
		},
		{
			code: 'const records=read(); const items=records; consume(items); consume(items);',
			errors: [{ messageId: 'alias' }],
		},
		{
			code: 'function f(user){const current=user; const selected=current; consume(selected);}',
			errors: [{ messageId: 'alias' }, { messageId: 'alias' }],
		},
		{
			code: 'function f({value}){const copy=value; return ()=>copy;}',
			errors: [{ messageId: 'alias' }],
		},
		{
			code: 'let value=read(); const copy=value; use({copy});',
			errors: [{ messageId: 'alias' }],
		},
	],
});
UNTYPED_RULE_TESTER.run('no-useless-alias', eslintRule(NO_USELESS_ALIAS), {
	valid: [
		'function f(value){const saved=value;return (value)=>saved;}',
		'function f(value){const saved=value;value++;return saved;}',
	],
	invalid: [
		{
			code: 'function f(value){const saved=value;return ()=>saved;}',
			errors: [{ messageId: 'alias' }],
		},
	],
});
