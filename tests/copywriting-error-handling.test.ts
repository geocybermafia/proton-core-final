import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getChatPersonaErrorMessage } from '../src/lib/gemini';

const ROOT = process.cwd();

/**
 * Mirrors the exact error-vs-success gating in CopywritingView.handleGenerate
 * to verify all state transitions deterministically without requiring a DOM runner.
 */
async function simulateCopywritingGenerate(params: {
  previousResult: { hook: string; body: string; cta: string } | null;
  previousStoredDraft: string | null;
  callAi: () => Promise<{ text: string; metadata?: Record<string, unknown> }>;
  language: 'en' | 'ka';
  brandName: string;
}) {
  let result = params.previousResult;
  let storedDraft = params.previousStoredDraft;
  let generationError: string | null = null;
  const toasts: Array<{ msg: string; type: string }> = [];

  generationError = null;
  try {
    const aiResponse = await params.callAi();
    if (!aiResponse || typeof aiResponse.text !== 'string' || !aiResponse.text.trim()) {
      throw new Error('502 BadGateway: AI returned an empty copywriting response.');
    }

    const parsed = JSON.parse(aiResponse.text);
    const finalHook = String(parsed.hook ?? '').trim();
    const finalBody = String(parsed.body ?? '').trim();
    const finalCta = String(parsed.cta ?? '').trim();

    if (!finalBody && !finalHook) {
      throw new Error('502 BadGateway: AI returned an empty copywriting response.');
    }

    generationError = null;
    result = { hook: finalHook, body: finalBody, cta: finalCta };
    storedDraft = JSON.stringify({
      title: finalHook,
      hook: finalHook,
      body: finalBody,
      cta: finalCta,
      brandName: params.brandName,
    });
  } catch (err) {
    const errStr = err instanceof Error ? err.message : String(err ?? '');
    const lowerErr = errStr.toLowerCase();
    const isSpecificClientError =
      errStr.includes('401') ||
      lowerErr.includes('unauthorized') ||
      lowerErr.includes('authentication required') ||
      errStr.includes('429') ||
      errStr.includes('RESOURCE_EXHAUSTED') ||
      lowerErr.includes('quota') ||
      lowerErr.includes('limit');

    const errorMessage = isSpecificClientError
      ? getChatPersonaErrorMessage(err, params.language)
      : (params.language === 'ka'
        ? 'სარეკლამო ტექსტის გენერაცია ვერ შესრულდა. გთხოვთ, სცადოთ მოგვიანებით.'
        : 'Ad copy generation failed. Please try again later.');

    generationError = errorMessage;
    toasts.push({ msg: errorMessage, type: 'error' });
  }

  return { result, storedDraft, generationError, toasts };
}

describe('AI Copywriting & chatWithPersona error handling', () => {
  it('1. successful AI response is accepted, displayed, and persisted', async () => {
    const outcome = await simulateCopywritingGenerate({
      previousResult: null,
      previousStoredDraft: null,
      language: 'ka',
      brandName: 'Proton Cafe',
      callAi: async () => ({
        text: JSON.stringify({
          hook: 'დილის არომატი თბილისში',
          body: 'ახლად მოხალული ყავა ყოველდღე.',
          cta: 'შეუკვეთე ახლავე #ProtonCafe',
        }),
      }),
    });

    assert.equal(outcome.generationError, null);
    assert.equal(outcome.toasts.length, 0);
    assert.deepEqual(outcome.result, {
      hook: 'დილის არომატი თბილისში',
      body: 'ახლად მოხალული ყავა ყოველდღე.',
      cta: 'შეუკვეთე ახლავე #ProtonCafe',
    });
    assert.ok(outcome.storedDraft);
    assert.equal(JSON.parse(outcome.storedDraft!).hook, 'დილის არომატი თბილისში');
  });

  it('2 & 3. API failure or empty response is never treated as ad copy or persisted', async () => {
    const failures = [
      () => Promise.reject(new Error('502 BadGateway: Upstream Gemini processing failed.')),
      () => Promise.reject(new Error('429 ResourceExhausted: Rate limit reached.')),
      () => Promise.reject(new Error('401 Unauthorized: Authentication required or session expired.')),
      () => Promise.resolve({ text: '   ' }),
    ];

    for (const failCall of failures) {
      const outcome = await simulateCopywritingGenerate({
        previousResult: null,
        previousStoredDraft: null,
        language: 'ka',
        brandName: 'Proton',
        callAi: failCall,
      });

      assert.equal(outcome.result, null);
      assert.equal(outcome.storedDraft, null);
      assert.ok(outcome.generationError && outcome.generationError.length > 0);
      assert.equal(outcome.toasts.length, 1);
      assert.equal(outcome.toasts[0].type, 'error');
    }
  });

  it('4. getChatPersonaErrorMessage returns clear localized messages for auth, quota, and generic errors', () => {
    assert.equal(
      getChatPersonaErrorMessage(new Error('401 Unauthorized'), 'ka'),
      'AI ფუნქციების გამოსაყენებლად გთხოვთ გაიაროთ ავტორიზაცია.'
    );
    assert.equal(
      getChatPersonaErrorMessage(new Error('401 Unauthorized'), 'en'),
      'Please sign in to your PROTON account to use AI features.'
    );
    assert.equal(
      getChatPersonaErrorMessage(new Error('429 RESOURCE_EXHAUSTED'), 'ka'),
      'დღიური AI მოთხოვნების ლიმიტი ამოიწურა. შეგიძლიათ Settings-იდან ჩართოთ ოფლაინ რეჟიმი ან ცოტა ხანში სცადოთ თავიდან.'
    );
    assert.equal(
      getChatPersonaErrorMessage(new Error('429 quota exceeded'), 'en'),
      'Daily AI request limit reached. You can turn on Offline Mode in Settings or try again shortly.'
    );
    assert.equal(
      getChatPersonaErrorMessage(new Error('502 Upstream Gemini processing failed'), 'ka'),
      'AI დროებით მიუწვდომელია. გთხოვთ, ცოტა ხანში სცადოთ თავიდან.'
    );
    assert.equal(
      getChatPersonaErrorMessage(new Error('502 Upstream Gemini processing failed'), 'en'),
      'AI is temporarily unavailable. Please try again shortly.'
    );
  });

  it('5. previous successful result and stored draft are preserved when a retry fails', async () => {
    const prevResult = {
      hook: 'Previous Winning Hook',
      body: 'Previous body copy',
      cta: '#KeepMe',
    };
    const prevStored = JSON.stringify({
      id: 'ad-copy-123',
      title: prevResult.hook,
      ...prevResult,
      brandName: 'Proton',
    });

    const outcome = await simulateCopywritingGenerate({
      previousResult: prevResult,
      previousStoredDraft: prevStored,
      language: 'en',
      brandName: 'Proton',
      callAi: async () => {
        throw new Error('502 BadGateway: Upstream Gemini processing failed.');
      },
    });

    assert.deepEqual(outcome.result, prevResult);
    assert.equal(outcome.storedDraft, prevStored);
    assert.equal(outcome.generationError, 'Ad copy generation failed. Please try again later.');
    assert.equal(outcome.toasts.length, 1);
  });

  it('6. source contracts verify client, server, CreativeStudioHub, PersonasView, and App.tsx all propagate errors safely', () => {
    const geminiClientSrc = fs.readFileSync(path.join(ROOT, 'src/lib/gemini.ts'), 'utf8');
    const geminiServerSrc = fs.readFileSync(path.join(ROOT, 'src/lib/gemini-server.ts'), 'utf8');
    const studioSrc = fs.readFileSync(path.join(ROOT, 'src/components/CreativeStudioHub.tsx'), 'utf8');
    const personasSrc = fs.readFileSync(path.join(ROOT, 'src/components/PersonasView.tsx'), 'utf8');
    const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');

    // Client chatWithPersona must throw on res.error, empty responses, and non-abort errors while keeping AbortError quiet
    const clientChatStart = geminiClientSrc.indexOf('export async function chatWithPersona(');
    const clientChatEnd = geminiClientSrc.indexOf('export async function generateNewPersona(');
    const clientChatBlock = geminiClientSrc.slice(clientChatStart, clientChatEnd);
    assert.ok(clientChatBlock.includes('if (res?.error)'));
    assert.ok(clientChatBlock.includes("res.errorCode === 'gemini/rate-limit'"));
    assert.ok(clientChatBlock.includes("res.errorCode === 'gemini/service-unavailable'"));
    assert.ok(clientChatBlock.includes("if (!res || typeof res.text !== 'string' || !res.text.trim())"));
    assert.ok(clientChatBlock.includes("error?.name === 'AbortError'"));
    assert.ok(clientChatBlock.includes('throw error instanceof Error ? error : new Error'));
    assert.ok(!clientChatBlock.includes('AI is temporarily unavailable'));
    assert.ok(!clientChatBlock.includes('AI დროებით მიუწვდომელია'));

    // Server chatWithPersona must explicitly flag failures with error: true and errorCode (never silent plain text)
    const serverChatStart = geminiServerSrc.indexOf('export async function chatWithPersona(');
    const serverChatEnd = geminiServerSrc.indexOf('export async function generateNewPersona(');
    const serverChatBlock = geminiServerSrc.slice(serverChatStart, serverChatEnd);
    assert.ok(!serverChatBlock.includes("I'm sorry, I couldn't process that request."));
    assert.ok(serverChatBlock.includes('error: true'));
    assert.ok(serverChatBlock.includes('"gemini/empty-response"'));
    assert.ok(serverChatBlock.includes('"gemini/rate-limit"'));
    assert.ok(serverChatBlock.includes('"gemini/service-unavailable"'));
    assert.ok(serverChatBlock.includes('"gemini/upstream-error"'));

    // CreativeStudioHub must validate non-empty text, render inline error alert, and never clear result on error
    assert.ok(studioSrc.includes('const [generationError, setGenerationError] = useState<string | null>(null);'));
    assert.ok(studioSrc.includes("if (!aiResponse || typeof aiResponse.text !== 'string' || !aiResponse.text.trim())"));
    assert.ok(studioSrc.includes('role="alert"'));
    assert.ok(studioSrc.includes('setGenerationError(errorMessage);'));
    assert.ok(!studioSrc.includes('setResult(null)'));

    // PersonasView must use shared error helper (preserving 401/429 messages) and keep AbortError guard
    assert.ok(personasSrc.includes('getChatPersonaErrorMessage(error, language)'));
    assert.ok(personasSrc.includes('if (controller.signal.aborted)'));

    // App.tsx handleEnhancePrompt must show toast on error instead of failing silently
    assert.ok(appSrc.includes('Failed to enhance prompt. Please try again later.'));
    assert.ok(appSrc.includes('handleAiSuggestTasks'));
  });
});
