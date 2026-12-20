import { OXLINT_RULE_TESTER } from '#testing/oxlint-rule-tester.ts';

import { PREFER_SHADOWING } from './index.ts';

const shadow = { messageId: 'shadow' };
const rename = { messageId: 'rename' };
OXLINT_RULE_TESTER.run('prefer-shadowing', PREFER_SHADOWING, {
	valid: [
		'const x=1; try{}catch({x:innerX}){const x=2;}',
		'const x=1; try{}catch(x){const {x:innerX}=row;}',
		'function f(){var x; {const {x:innerX}=obj; var x;} }',
		'const user = 1; namespace N { export const {user:innerUser} = row; }',
		'const x=1; {const {x:innerX}=row; (eval as any)("innerX");}',
		'function f({user: innerUser}) { return innerUser; }',
		'const user = a; function f({user: innerUser}) { return () => user + innerUser; }',
		'const user = a; function f({user: innerUser}) { return items.map(user => innerUser); }',
		'const user = a; { log(user); const {user: innerUser} = b; }',
		'const user = a; { const {user: innerUser} = user; }',
		'const user = a; function f({user: innerUser = user}) {}',
		'const user = a; for (const {user: innerUser} of user.rows) use(innerUser);',
		'const user = a; function f(user, {user: innerUser}) {}',
		'const user = a; function f({user: innerUser}) { eval("innerUser"); }',
		'type user = string; function f({user: innerUser}) {}',
		'const user = a; function f({[user]: innerUser}) {}',
		'const user = a; function f() { const user2 = user; }',
		'const user = a; function f() { let local; ({user: local} = row); }',
		'const user = a; function f({user: user}) {}',
	],
	invalid: [
		{
			code: 'const x=a; function f(){const {x:innerX}=row; /** @type {typeof innerX} */ let current;}',
			output: null,
			errors: [shadow],
		},
		{
			code: 'const user=a; function f(){const innerUser2=row; use(innerUser2);}',
			output: null,
			errors: [
				{
					...shadow,
					suggestions: [
						{
							...rename,
							output: 'const user=a; function f(){const user=row; use(user);}',
						},
					],
				},
			],
		},
		{
			code: 'const x=a; function f(){const {x:innerX}=b;{use(innerX);const {x:localX}=c;use(localX)}}',
			output: 'const x=a; function f(){const {x}=b;{use(x);const {x:localX}=c;use(localX)}}',
			errors: [shadow],
		},
		{
			code: 'const async = a; { let {async: innerAsync} = row; for (innerAsync of rows) use(innerAsync); }',
			output: null,
			errors: [shadow],
		},
		{
			code: 'const x=1; {let {x:innerX}=row; innerX! = () => 1;}',
			output: null,
			errors: [
				{
					...shadow,
					suggestions: [{ ...rename, output: 'const x=1; {let {x}=row; x! = () => 1;}' }],
				},
			],
		},
		{
			code: 'const user = a; rows.map(({user: innerUser}) => ({innerUser}));',
			output: 'const user = a; rows.map(({user}) => ({innerUser: user}));',
			errors: [shadow],
		},
		{
			code: 'const user = a; { let {nested: {["user"]: user2 = fallback}} = row; user2++; ({user2} = obj); }',
			output: 'const user = a; { let {nested: {user = fallback}} = row; user++; ({user2: user} = obj); }',
			errors: [shadow],
		},
		{
			code: 'const user = a; for (const {user: localUser} of rows) run(() => localUser.id);',
			output: 'const user = a; for (const {user} of rows) run(() => user.id);',
			errors: [shadow],
		},
		{
			code: 'const range = a; { const {range: commentRange} = b; use(commentRange); }',
			output: null,
			errors: [
				{
					...shadow,
					suggestions: [
						{
							...rename,
							output: 'const range = a; { const {range} = b; use(range); }',
						},
					],
				},
			],
		},
		{
			code: 'const user = a; rows.map((user2: User) => user2.id);',
			output: null,
			errors: [
				{
					...shadow,
					suggestions: [
						{ ...rename, output: 'const user = a; rows.map((user: User) => user.id);' },
					],
				},
			],
		},
		{
			code: 'const error = a; try {} catch (innerError) { log(innerError); }',
			output: null,
			errors: [
				{
					...shadow,
					suggestions: [
						{
							...rename,
							output: 'const error = a; try {} catch (error) { log(error); }',
						},
					],
				},
			],
		},
		{
			code: 'const user = a; function f({user: innerUser = () => 1}) {}',
			output: null,
			errors: [
				{
					...shadow,
					suggestions: [
						{ ...rename, output: 'const user = a; function f({user = () => 1}) {}' },
					],
				},
			],
		},
		{
			code: 'const user = a; function f({user: /* keep */ innerUser}) {}',
			output: null,
			errors: [shadow],
		},
		{
			code: 'const user = a; function f({user: left}, {user: right}) {}',
			output: null,
			errors: [shadow, shadow],
		},
	],
});
