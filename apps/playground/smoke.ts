// Only run by the isolated synthetic development smoke test.
export function smoke(draftText: () => string, report: (data: unknown) => void) {
  const started = performance.now();
  let anchor: number | undefined,
    previous = '',
    before = 0;
  const timer = setInterval(() => {
    const view = document.querySelector<HTMLElement>('[data-thread]');
    const body = view?.textContent || '';
    const checks = (body.match(/Check \d+ complete/g) || []).length;
    const markdown = !!view?.querySelector('[data-streamdown="strong"], strong');
    const tail = view?.querySelector<HTMLElement>('[data-exchange]:last-child');
    const doneFold = !!view?.querySelector('[title="Done"]');
    const visibleBeforeTool = (tail || view)?.innerText.includes('Inspecting the version file.');
    const edit = body.includes('version.ts');
    const done = body.includes('Ready for review.');
    const first = body.includes('Plan the release');
    const second = body.includes('Review changes');
    const height = view?.scrollHeight || 0;
    const top = view?.scrollTop || 0;
    if (view && done && checks && anchor === undefined && height > view.clientHeight + 250) {
      if (first) {
        view.dispatchEvent(new WheelEvent('wheel', { deltaY: -240, bubbles: true }));
        view.scrollTop -= 240;
      }
      before = checks;
      previous = view.scrollTop.toString();
      anchor = height;
      return;
    }
    const timeout = performance.now() - started > 30000;
    if (!timeout && (anchor === undefined || checks <= before || height <= anchor)) return;
    if (!timeout && second && view && height - view.clientHeight - top > 3) return;
    clearInterval(timer);
    const gap = height - (view?.clientHeight || 0) - top;
    checkComposer(draftText, first, report, {
      doneFold,
      visibleBeforeTool,
      first,
      second,
      markdown,
      edit,
      done,
      checks,
      timeout,
      height,
      top,
      gap,
      before,
      previous,
      anchor,
      exchanges: view?.querySelectorAll('[data-exchange]').length,
      passed: !!(
        !doneFold &&
        visibleBeforeTool &&
        markdown &&
        edit &&
        done &&
        !timeout &&
        checks > before &&
        first !== second &&
        (first ? Math.abs(top - Number(previous)) < 3 && gap > 150 : gap < 4)
      ),
    });
  }, 200);
}
// Run only with the synthetic demo adapter. Keep a draft in one pane and
// submit from the active pane while both transcripts continue to update.
function checkComposer(
  draftText: () => string,
  first: boolean,
  report: (data: unknown) => void,
  checks: Record<string, unknown>,
) {
  const field = document.querySelector<HTMLTextAreaElement>('.session-input textarea');
  if (!field) {
    report({ ...checks, passed: false, missingInput: true });
    return;
  }
  const token = first ? 'Unsent alpha draft' : 'Synthetic beta message';
  const restored = field.value === token;
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  setter.call(field, token);
  field.dispatchEvent(new Event('input', { bubbles: true }));
  setTimeout(() => {
    const button = document.querySelector<HTMLButtonElement>('.session-input .send-btn');
    const canSubmit = !!button && !button.disabled;
    let draftConnected = false;
    try {
      draftConnected = draftText() === token;
    } catch {}
    if (!first) button?.click();
    setTimeout(
      () => {
        const body = document.querySelector('[data-thread]')?.textContent || '';
        const echoes = body.split('Synthetic beta message').length - 1;
        const correct = first
          ? field.value === token && echoes === 0
          : field.value === '' && echoes === 1 && body.includes('Demo reply');
        const finish = (interaction: boolean) =>
          report({
            interaction,
            restored,
            draftConnected,
            ...checks,
            model: document.querySelector('.session-input')?.textContent?.includes('Atlas'),
            reasoning: document.querySelector('.session-input')?.textContent?.includes('High'),
            canSubmit,
            echoes,
            correct,
            passed: !!checks.passed && canSubmit && correct && interaction && draftConnected,
          });
        if (first) {
          finish(true);
          return;
        }
        document.querySelector<HTMLButtonElement>('.turn-controls button')?.click();
        let phase = 0;
        const timer = setInterval(() => {
          const allow = document.querySelector<HTMLButtonElement>(
            'section[aria-label="Permission request"] button',
          );
          const input = document.querySelector<HTMLInputElement>('.session-input form input');
          if (allow && phase === 0) {
            phase++;
            allow.click();
          } else if (input && phase === 1) {
            phase++;
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
              input,
              'beta',
            );
            input.dispatchEvent(new Event('input', { bubbles: true }));
          } else if (phase === 2) {
            phase++;
            document
              .querySelector<HTMLButtonElement>('.session-input form button[type=submit]')
              ?.click();
          }
          if (
            document.querySelector('[data-thread]')?.textContent?.includes('Demo interaction accepted')
          ) {
            clearInterval(timer);
            clearTimeout(deadline);
            finish(true);
          }
        }, 100);
        const deadline = setTimeout(() => {
          clearInterval(timer);
          finish(false);
        }, 5000);
      },
      first ? 4500 : 1800,
    );
  }, 300);
}
