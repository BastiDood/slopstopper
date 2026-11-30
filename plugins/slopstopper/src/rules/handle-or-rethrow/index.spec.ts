import { OXLINT_RULE_TESTER } from '#testing/oxlint-rule-tester.ts';

import { HANDLE_OR_RETHROW } from './index.ts';

OXLINT_RULE_TESTER.run('handle-or-rethrow', HANDLE_OR_RETHROW, {
	valid: [
		// Narrowing with `instanceof` and rethrowing unexpected errors.
		'function f() { try { g(); } catch (error) { if (!(error instanceof NotFound)) throw error; return fallback; } }',
		// Checking with `Error.isError`, then suppressing the expected error and rethrowing the rest.
		"async function f() { try { return await import('x'); } catch (error) { if (Error.isError(error) && 'code' in error && error.code === 'ERR_MODULE_NOT_FOUND') return; throw error; } }",
		// Wrapping with `cause`.
		"try { g(); } catch (error) { throw new AppError('x', { cause: error }); }",
		// Recording and recovering.
		'function f() { try { return g(); } catch (error) { logger.warn(error); return fallback; } }',
		// Recording and rethrowing.
		'try { g(); } catch (error) { logger.error({ error }); throw error; }',
		// Referenced only inside a nested function.
		'try { g(); } catch (error) { setTimeout(() => report(error)); }',
		// Rethrowing without referencing the error.
		"try { g(); } catch (error) { throw new AppError('x'); }",
		// A throw inside a `try` without a `catch` still leaves the clause.
		'try { g(); } catch (error) { try { throw new Error(); } finally { cleanup(); } }',
		// A throw inside the inner catch body leaves the outer clause too.
		'try { g(); } catch (error) { try { h(); } catch (inner) { throw inner; } }',
		// An unbound catch is left to `preserve-caught-error` with `requireCatchParameter`.
		'function f() { try { return g(); } catch { return fallback; } }',
		// A destructured binding that is used.
		'try { g(); } catch ({ message }) { logger.warn(message); }',
	],
	invalid: [
		// Neither referenced nor rethrown.
		{
			code: 'function f() { try { return g(); } catch (error) { return fallback; } }',
			errors: [{ messageId: 'swallowed', data: { error: 'error' } }],
		},
		// A throw only inside a nested function does not rethrow.
		{
			code: 'try { g(); } catch (error) { return () => { throw new Error(); }; }',
			errors: [{ messageId: 'swallowed', data: { error: 'error' } }],
		},
		// A throw caught by an inner try does not leave the outer clause.
		{
			code: 'try { g(); } catch (error) { try { throw new Error(); } catch (inner) { logger.warn(inner); } }',
			errors: [{ messageId: 'swallowed', data: { error: 'error' } }],
		},
		// A destructured binding that is never used.
		{
			code: 'try { g(); } catch ({ message }) { cleanup(); }',
			errors: [{ messageId: 'swallowed', data: { error: '{ message }' } }],
		},
	],
});
