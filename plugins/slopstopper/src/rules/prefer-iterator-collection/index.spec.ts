import { OXLINT_RULE_TESTER } from '#testing/oxlint-rule-tester.ts';

import { PREFER_ITERATOR_COLLECTION } from './index.ts';

OXLINT_RULE_TESTER.run('prefer-iterator-collection', PREFER_ITERATOR_COLLECTION, {
	valid: [
		'function f(Array, xs:number[]){return Array.from(xs.values())}',
		'function f(Set){const xs = new Set(); return [...xs.values()]}',
		'function f(){const xs=new Map();return xs.entries().toArray()}',
		'const o={values(){return [1,2]}}; [...o.values()]',
		'const o={values(){return {toArray(){return [1]}}}}; o.values().toArray().map(x=>x)',
		'function f(xs:number[]){return Array.from(xs.values(), x=>x)}',
		'function f(xs:number[]){return [0,...xs.values()]}',
		'function f(xs:number[]){return xs.values().toArray()}',
		'function f(xs:number[]){return xs.values().toArray().map((x,i,a)=>a[i])}',
	],
	invalid: [
		{
			code: 'function f(xs:number[]){return [...xs.values()]}',
			errors: [{ messageId: 'report' }],
		},
		{
			code: 'function f(xs:number[]){return Array.from(xs.values())}',
			errors: [{ messageId: 'report' }],
		},
		{
			code: 'function f(xs:Map<string,string>){return [...xs.values()]}',
			errors: [{ messageId: 'report' }],
		},
		{
			code: 'const xs = new Set(); [...xs.keys()].every(x=>x)',
			errors: [{ messageId: 'report' }],
		},
		{
			code: 'function f(xs:number[]){return xs.values().toArray().map(x=>x+1)}',
			errors: [{ messageId: 'report' }],
		},
		{
			code: 'function f(xs:number[]){return [...xs.values().filter(x=>x>0)]}',
			errors: [{ messageId: 'report' }],
		},
	],
});
