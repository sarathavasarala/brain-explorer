import { esc } from './format.js';

export function renderCheck(check, stepIndex, pathwayId = '', isLastStep = false, { isLab = false } = {}) {
  if (!check || !check.ask || !Array.isArray(check.choices)) return '';

  const feedbackJson = esc(JSON.stringify(check.feedback || []));
  const nextHash = isLastStep ? (isLab ? '#/labs' : '#/pathways') : `#/p/${pathwayId}/${stepIndex + 1}`;
  const nextLabel = isLastStep ? (isLab ? 'Back to labs' : 'All pathways') : 'Next step';

  return `
    <div class="check-card" data-check-answer="${check.answer}" data-feedback="${feedbackJson}">
      <div class="check-eyebrow">Quick check</div>
      <p class="check-ask">${esc(check.ask)}</p>
      <div class="check-choices">
        ${check.choices.map((choice, i) => `
          <button type="button" class="check-choice" data-choice="${i}">
            ${esc(choice)}
          </button>
        `).join('')}
      </div>
      <div class="check-feedback" role="status" aria-live="polite" hidden></div>
      <div class="check-footer">
        <a href="${nextHash}" class="check-next" hidden>${nextLabel}</a>
        <div class="check-footer-actions">
          <button type="button" class="check-reveal" data-check-reveal hidden>Reveal answer</button>
          ${!isLastStep ? '<button type="button" class="check-skip" data-act="next">Skip</button>' : ''}
        </div>
      </div>
    </div>
  `;
}
