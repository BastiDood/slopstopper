import { eslintRule, UNTYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';
import { OXLINT_RULE_TESTER } from '#testing/oxlint-rule-tester.ts';

import { NO_REPEATED_CALLS } from './index.ts';

OXLINT_RULE_TESTER.run('no-repeated-calls', NO_REPEATED_CALLS, {
	valid: [
		'import { log } from "lib"; function f(s:string){log(s); log(s)}',
		'import { read } from "lib"; function f(s:string){return ready ? read(s) : read(s)}',
		'import { read } from "lib"; function f(s:string){return read(s) + read(s + "x")}',
		'import { read } from "lib"; function f(s:string){const first=read(s); {const s="another"; return first + read(s)}}',
		'function outer(callback:()=>number) { callback(); callback(); return 1 }',
		'function f(s:string){function reset(){s="changed"} use(s.trim());reset();use(s.trim())}',
		'function f(s:string){return [s.trim(),s.trimStart()]}',
		'let total=0; function count(n:number){return total+=n} count(2); count(2);',
		'const wrap = (n:number) => ({n}); use(wrap(1),wrap(1));',
		'function read(n:number){return n+offset} use(read(1), read(1));',
		'const f = (x=next())=>x; use(f(),f());',
		'const f = async (x:number)=>x; use(f(1),f(1));',
		'const f = (x:number)=>x+1; use(f(value()),f(value()));',
		'function f(){return Date.now()+Date.now()+Math.random()+Math.random()}',
		'function f(queue:string[]){return [queue.pop(),queue.pop()]}',
		'function f(s:string){return [read(s),read(s)]}',
		'function f(Math: {floor(x:number):number},x:number){return Math.floor(x)+Math.floor(x)}',
		'function f(s:string){return s.slice(1)+s.slice(2)}',
		'function f(s:string){return [s.toLowerCase(),s.toUpperCase()]}',
		'function f(s:string){if (ready) use(s.trim()); return s.trim()}',
		'function f(s:string){use?.(s.trim()); return s.trim()}',
		'function f(s:string){use(s.trim()); {const s = "other"; use(s.trim())}}',
		'function f(s:string){return s.slice(1).slice(1)}',
		'function f(s:string){use(s.trim()); for (const x of xs) use(s.trim())}',
		'function f(s:string){return [s.includes(next()),s.includes(next())]}',
		'function f(s:string,t:string){return s.trim()+t.trim()}',
		'function f(s:string){s.trim(); s = read(); s.trim()}',
		'function f(s:string){return ok ? s.trim() : s.trim()}',
		'function f(s:{trim():string}){return s.trim().trim()}',
		'function f(s:string){return [()=>s.trim(),()=>s.trim()]}',
	],
	invalid: [
		{
			code: 'import {format} from "external"; function f(s:string){return format(s) + format( /* input */ s)}',
			errors: [{ messageId: 'report' }],
		},
		{
			code: 'function f(s:string){return [s.split(" "),s.split(" ")]}',
			errors: [{ messageId: 'report' }],
		},
		{
			code: 'const double = (n:number) => n * 2; use(double(2),double(2));',
			errors: [{ messageId: 'report' }],
		},
		{
			code: 'function clean(s:string){return s.trim()} function show(s:string){if (!clean(s)) return; print(clean(s))}',
			errors: [{ messageId: 'report' }],
		},
		{
			code: 'function f(s:string){return parseInt(s,10)+parseInt(s,10)}',
			errors: [{ messageId: 'report' }],
		},
		{
			code: 'function f(x:number){return Math.floor(x)+Math.floor(x)+Math.floor(x)}',
			errors: [{ messageId: 'report' }],
		},
		{
			code: 'function f(s:string){return s.slice(1)+s.slice(1)}',
			errors: [{ messageId: 'report' }],
		},
		{
			code: 'function f(s:string){if(s.startsWith("x")) return s.startsWith("x")}',
			errors: [{ messageId: 'report' }],
		},
		{
			code: 'function f(s:string){return s.toUpperCase().toUpperCase()}',
			errors: [{ messageId: 'reapplied' }],
		},
		{
			code: 'function f(s:string){return s.trim().trim()}',
			errors: [{ messageId: 'reapplied' }],
		},
		{
			code: 'function f(sql:string){return sql.trim().length > 0 ? sql.trim() : null}',
			errors: [{ messageId: 'report' }],
		},
		{
			code: 'function f(s:string){const a=s.trim(); return a.trim()}',
			errors: [{ messageId: 'reapplied' }],
		},
		{
			code: 'function f(s:string){const a=s.trim(); return s.trim()}',
			errors: [{ messageId: 'report' }],
		},
	],
});

UNTYPED_RULE_TESTER.run('no-repeated-calls', eslintRule(NO_REPEATED_CALLS), {
	valid: ['function f(x: number) { return ok ? Math.ceil(x) : Math.ceil(x); }'],
	invalid: [
		{
			code: 'function f(x: number) { return Math.ceil(x) + Math.ceil(x); }',
			errors: [{ messageId: 'report' }],
		},
	],
});
