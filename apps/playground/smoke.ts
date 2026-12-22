// Only run by the isolated synthetic development smoke test.
export function smoke(report: (data: unknown) => void) {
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
    checkComposer(first, report, {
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
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  setter.call(field, token);
  field.dispatchEvent(new Event('input', { bubbles: true }));
  setTimeout(() => {
    const button = document.querySelector<HTMLButtonElement>('.session-input .send-btn');
    const canSubmit = !!button && !button.disabled;
    if (!first) button?.click();
    setTimeout(
      () => {
        const body = document.querySelector('[data-thread]')?.textContent || '';
        const echoes = body.split('Synthetic beta message').length - 1;
        const correct = first
          ? field.value === token && echoes === 0
          : field.value === '' && echoes === 1 && body.includes('Demo reply');
        report({
          ...checks,
          canSubmit,
          echoes,
          correct,
          passed: !!checks.passed && canSubmit && correct,
        });
      },
      first ? 4500 : 1800,
    );
  }, 300);
}
