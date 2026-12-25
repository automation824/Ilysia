/**
 * Sending one of the artist's JotForms from our own styled form (same field names as the JotForm).
 * The hidden fields are filled in the way JotForm's own form page fills them on submit.
 */
export function prepareJotForm(form: HTMLFormElement, startedAt: number) {
  const id = form.querySelector<HTMLInputElement>('input[name="formID"]')!.value;
  const t = Date.now();
  const set = (name: string, v: string) => { const el = form.querySelector<HTMLInputElement>(`input[name="${name}"]`); if (el) el.value = v; };
  set('simple_spc', `${id}-${id}`);
  set('submitSource', 'form');
  set('submitDate', String(t));
  const tr = form.querySelector<HTMLInputElement>('input[name="jsExecutionTracker"]');
  if (tr) tr.value = `${tr.defaultValue}=>init-started:${startedAt}=>init-complete:${startedAt + 1}=>onsubmit-fired:${t}=>submit-validation-passed:${t}`;
}

/** POST to JotForm. Cross-origin, so the answer is opaque: resolving means the request reached JotForm. */
export async function postJotForm(form: HTMLFormElement, startedAt: number): Promise<boolean> {
  prepareJotForm(form, startedAt);
  const body = new FormData(form);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  try {
    await fetch(form.action, { method: 'POST', mode: 'no-cors', body, signal: ctl.signal });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
