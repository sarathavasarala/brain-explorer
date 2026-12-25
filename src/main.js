import { structures, byId, anchorById, groups, levels, pathways, anchors, validate, sourceOf, chemicals, chemicalGroups, getChemTabs, cells, cellGroups, getCellTabs, chemById, cellById, roleForState } from './content/index.js';
import { createBrainScene } from './scene/brain-scene.js';
import { playStep, chemLensConfig } from './scene/player.js';
import { renderSidebar } from './ui/sidebar.js';
import { renderStructure, renderPathway, renderHome } from './ui/explainer.js';
import { renderAsk, renderChat, scriptToPathwayJs } from './ui/ask.js';
import { renderLibraryShell, renderLibraryBody, libraryHeaderCopy } from './ui/library.js';
import { renderChemHome, renderChem } from './ui/chem.js';
import { renderCellHome, renderCell } from './ui/cell.js';
import { setStepperStage, getStepperStage, setDrugMode, toggleStepperPlay, stopStepperPlay, renderSynapseStepper, stageForDrug, setHighlightedReceptor, getHighlightedReceptor } from './ui/synapse-stepper.js';
import { ask, cached, normalise } from './services/ask.js';
import { sendChat, getAiConfig, saveAiConfig, clearAiConfig, hasAiKey } from './services/chat.js';
import { telemetry } from './services/telemetry.js';
import { reportError, installGlobalErrorHandlers } from './services/errors.js';
import { findTerm, esc } from './ui/format.js';
import { icon } from './ui/icons.js';
import { initBottomSheet } from './ui/sheet.js';
import { createRunner } from './stage/run.js';

installGlobalErrorHandlers();

const $ = (sel) => document.querySelector(sel);
const appEl = $('.app');
const listEl = $('#list');
const explainerSheetEl = $('#explainer-sheet');
const sheetHandleEl = $('#sheet-handle');
const explainerEl = $('#explainer');
const bottomSheet = initBottomSheet({
  sheetEl: explainerSheetEl,
  handleEl: sheetHandleEl,
  contentEl: explainerEl,
  onStateChange: (s) => {
    if (appEl) appEl.dataset.sheetState = s;
  },
});
const libraryEl = $('#library');
const hoverEl = $('#hover-label');
const tipEl = $('#tip');
const lensLegendEl = $('#lens-legend');
const stateLegendEl = $('#state-legend');
const cellInsetEl = $('#cell-inset');
const synapseStageEl = $('#synapse-stage');
const stageEl = $('.stage');
const sidebarToggleBtn = $('#sidebar-toggle');
const sidebarBackdrop = $('#sidebar-backdrop');
const sidebarEl = $('.sidebar');
const canAsk = true;

function setMobileSidebar(open) {
  if (!sidebarEl) return;
  sidebarEl.classList.toggle('is-open', open);
  if (sidebarBackdrop) sidebarBackdrop.classList.toggle('is-open', open);
  if (sidebarToggleBtn) {
    sidebarToggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    sidebarToggleBtn.classList.toggle('is-active', open);
  }
}

const INSET_PART_POS = {
  'prefrontal-cortex': [36, 42],
  'motor-cortex': [65, 30],
  'somatosensory-cortex': [75, 32],
  'parietal-lobe': [95, 36],
  'visual-cortex': [130, 56],
  'occipital-lobe': [126, 54],
  'temporal-lobe': [60, 68],
  'hippocampus': [70, 64],
  'striatum': [65, 52],
  'nucleus-accumbens': [54, 58],
  'substantia-nigra': [80, 72],
  'vta': [78, 70],
  'thalamus': [82, 52],
  'cerebellum': [118, 82],
  'spinal-cord': [90, 102],
  'medulla': [90, 92],
  'pons': [86, 82],
  'corpus-callosum': [76, 44],
  'amygdala': [58, 64],
  'hypothalamus': [72, 60],
  'auditory-cortex': [74, 54],
  'brocas-area': [44, 48],
  'wernickes-area': [96, 52],
};

function renderCellInset(cell) {
  if (!cellInsetEl) return;
  const where = cell?.where || [];
  const dots = where.map((id) => {
    const pos = INSET_PART_POS[id] || [75, 55];
    return `
      <circle cx="${pos[0]}" cy="${pos[1]}" r="8" fill="${cell.color || '#ffd36b'}" opacity="0.35"/>
      <circle cx="${pos[0]}" cy="${pos[1]}" r="3.5" fill="${cell.color || '#ffd36b'}"/>
    `;
  }).join('');

  cellInsetEl.href = `#/cell/${cell.id}/lives`;
  cellInsetEl.hidden = false;
  cellInsetEl.innerHTML = `
    <div class="cell-inset-head">
      <span>Where it lives</span>
      <span class="arrow">&rarr;</span>
    </div>
    <svg viewBox="0 0 150 110" aria-hidden="true">
      <path d="M 24 46 C 22 36, 34 22, 58 18 C 82 14, 114 18, 132 40 C 138 48, 136 58, 124 64 C 132 70, 132 82, 120 88 C 110 92, 100 90, 96 85 L 95 100 L 85 100 L 86 85 C 80 82, 65 80, 52 74 C 44 70, 42 60, 48 54 C 36 54, 25 52, 24 46 Z"
            fill="rgba(190, 200, 255, 0.06)" stroke="rgba(190, 200, 255, 0.28)" stroke-width="1.2"/>
      <path d="M 48 54 C 65 52, 85 55, 100 48" fill="none" stroke="rgba(190, 200, 255, 0.16)" stroke-width="1"/>
      <path d="M 72 18 C 70 32, 73 45, 78 52" fill="none" stroke="rgba(190, 200, 255, 0.16)" stroke-width="1"/>
      <path d="M 98 75 C 105 70, 120 70, 124 64" fill="none" stroke="rgba(190, 200, 255, 0.16)" stroke-width="1"/>
      ${dots}
    </svg>
  `;
}

const problems = validate();
if (problems.length) {
  console.warn(`[brain] ${problems.length} content problem(s):\n` + problems.join('\n'));
  reportError('content.validate', `Content validation found ${problems.length} problem(s)`, { problems: problems.slice(0, 10) });
}

const state = { query: '', libFilter: 'all', dict: 'parts', route: { type: 'home' }, playing: false, flown: '', chat: { turns: [], loading: false, currentQuery: '' } };
let timer = null;
let cellFireActive = false;

// ---------------------------------------------------------------- scene
const scene = createBrainScene($('#brain'), {
  structures,
  anchors,
  chemicals,
  labelsEl: $('#labels'),
  onHover(id, x, y) {
    const s = byId.get(id) || anchors.find((a) => a.id === id);
    if (!s) { hoverEl.classList.remove('is-on'); return; }
    hoverEl.innerHTML = `<i style="--c:${s.color}"></i>${esc(s.name)}`;
    hoverEl.style.transform = `translate(${x + 16}px, ${y + 14}px)`;
    hoverEl.classList.add('is-on');
  },
  onPick(id) {
    if (!id || !byId.has(id)) return;
    const level = state.route.type === 's' ? state.route.level : levels[0].id;
    location.hash = `#/s/${id}/${level}`;
  },
});

const runner = createRunner({
  scene,
  stageEl: $('.stage'),
  dockEl: $('#dock'),
});

// ---------------------------------------------------------------- routing
// #/            Parts home         #/s/<id>/<level>   a part
// #/chem        Chemicals home     #/chem/<id>/<tab>  a chemical
// #/cell        Cells home         #/cell/<id>/<tab>  a cell
// #/pathways    pathway library    #/p/<id>/<step>    a pathway tour
// #/ask         Ask intro          #/ask/<question>   a sketch
function parseHash() {
  const [type, id, extra, sub] = location.hash.replace(/^#\/?/, '').split('/');
  if (type === 's' && byId.has(id)) {
    const mapped = (extra === 'where' || extra === 'does') ? 'overview' : extra;
    return { type: 's', id, level: levels.some((l) => l.id === mapped) ? mapped : levels[0].id, state: sub || null };
  }
  if (type === 'p' && pathways.some((p) => p.id === id)) {
    const p = pathways.find((q) => q.id === id);
    return { type: 'p', id, step: Math.min(Math.max(parseInt(extra, 10) || 0, 0), p.steps.length - 1) };
  }
  if (type === 'pathways') return { type: 'library' };
  if (type === 'labs') return { type: 'labs' };
  if (type === 'ask') {
    let q = '';
    try { q = normalise(decodeURIComponent(id || '')); } catch { q = ''; }
    return { type: 'ask', query: q };
  }
  if (type === 'chem') {
    if (id && chemById.has(id)) {
      return { type: 'chem', id, tab: extra || 'overview', sub: sub || null };
    }
    return { type: 'chemhome' };
  }
  if (type === 'cell') {
    if (id && cellById.has(id)) {
      return { type: 'cell', id, tab: extra || 'shape' };
    }
    return { type: 'cellhome' };
  }
  return { type: 'home' };
}

const MODE = { home: 'parts', s: 'parts', chemhome: 'parts', chem: 'parts', cellhome: 'parts', cell: 'parts', library: 'library', labs: 'library', p: 'tour', ask: 'ask' };
const NAV = { parts: 'parts', library: 'pathways', tour: 'pathways', ask: 'ask' };

function setMode(route) {
  const mode = MODE[route.type] || 'parts';
  appEl.classList.remove('mode-parts', 'mode-library', 'mode-tour', 'mode-ask');
  appEl.classList.add(`mode-${mode}`);
  const navTarget = route.type === 'labs'
    ? 'labs'
    : (route.type === 'p' && pathways.find((q) => q.id === route.id)?.category === 'labs')
      ? 'labs'
      : NAV[mode];
  document.querySelectorAll('[data-mode]').forEach((a) => {
    const on = a.dataset.mode === navTarget;
    a.classList.toggle('is-on', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  libraryEl.hidden = mode !== 'library';

  const dict = (route.type === 'chemhome' || route.type === 'chem') ? 'chem'
             : (route.type === 'cellhome' || route.type === 'cell') ? 'cell'
             : 'parts';
  state.dict = dict;
  document.querySelectorAll('[data-dict]').forEach((a) => {
    const on = a.dataset.dict === dict;
    a.classList.toggle('is-on', on);
    if (on) a.setAttribute('aria-selected', 'true'); else a.removeAttribute('aria-selected');
  });
  const searchInput = $('#search');
  if (searchInput) {
    searchInput.placeholder = 'Search parts, chemicals, cells';
  }
}

function arcFor(from, c) {
  const incoming = c.dir === 'in';
  return { from: incoming ? c.id : from, to: incoming ? from : c.id, flow: c.dir === 'both' ? 'both' : 'forward' };
}

function routeEndpoints(route = []) {
  const ids = [];
  for (const r of route) {
    if (Array.isArray(r)) {
      if (typeof r[0] === 'string') ids.push(r[0]);
      if (typeof r[1] === 'string') ids.push(r[1]);
    } else if (r && typeof r === 'object') {
      if (r.from) ids.push(r.from);
      if (r.to) ids.push(r.to);
    }
  }
  return ids;
}

function normalizeArc(r, active) {
  if (Array.isArray(r)) {
    const [from, to, opts] = r;
    return { from, to, active, flow: opts?.flow || 'forward', speed: opts?.speed, lift: opts?.lift };
  }
  return { ...r, active };
}

function fly(ids, view, key, opts) {
  if (state.flown === key) return;
  state.flown = key;
  scene.flyTo(ids, view, opts);
}

function clearScene(key) {
  scene.setBody(false);
  scene.focus([]);
  scene.setArcs([]);
  scene.forceSlice(false);
  if (stateLegendEl) stateLegendEl.hidden = true;
  fly([], 'left', key);
}

const playerDeps = {
  fly,
  normalizeArc,
  routeEndpoints,
  chemLensConfig,
  byId,
  anchorById,
  chemById,
};

function showSketch(r, key) {
  const parts = (r.parts || []).filter((p) => byId.has(p.id));
  const script = {
    id: key,
    title: r.query,
    steps: [{ title: r.query, text: '', parts }],
  };
  playStep(scene, playerDeps, script, 0, { key });
}

function syncSynapseStage() {
  if (!synapseStageEl || !stageEl) return;
  const r = state.route;
  const isSynapseView = r.type === 'chem' && (r.tab === 'synapse' || r.tab === 'medicine');
  stageEl.classList.toggle('is-synapse', isSynapseView);
  if (appEl) appEl.classList.toggle('is-synapse', isSynapseView);
  synapseStageEl.hidden = !isSynapseView;
  if (!isSynapseView) return;

  const chem = chemById.get(r.id);
  if (!chem) return;
  synapseStageEl.style.setProperty('--accent', chem.color);
  synapseStageEl.innerHTML = renderSynapseStepper(chem, {
    stage: getStepperStage(),
    drugId: r.sub,
    tab: r.tab,
  });

  // Sync active receptor highlight in sidebar if on synapse tab
  const hiRec = getHighlightedReceptor();
  let activeEffect = null;
  explainerEl.querySelectorAll('.receptor-card[data-receptor-card]').forEach((card) => {
    const on = card.dataset.receptorCard === hiRec;
    card.classList.toggle('is-on', on);
    card.setAttribute('aria-pressed', on ? 'true' : 'false');
    if (on) activeEffect = card.dataset.receptorEffect || null;
  });
  explainerEl.querySelectorAll('.receptor-mode-item[data-effect-mode]').forEach((item) => {
    item.classList.toggle('is-active', item.dataset.effectMode === activeEffect);
  });
}

function syncLibraryView(filter) {
  const copy = libraryHeaderCopy(filter);
  libraryEl.querySelectorAll('.modes button[data-filter]').forEach((b) => {
    b.classList.toggle('is-on', b.dataset.filter === filter);
  });
  const titleEl = libraryEl.querySelector('#lib-title');
  if (titleEl && copy?.title != null) titleEl.textContent = copy.title;
  const subEl = libraryEl.querySelector('#lib-sub');
  if (subEl && copy?.sub != null) subEl.textContent = copy.sub;
  const bodyEl = libraryEl.querySelector('#lib-body');
  if (bodyEl) bodyEl.innerHTML = renderLibraryBody(filter);
}

function apply() {
  const prev = state.route;
  const r = (state.route = parseHash());
  if (r.type !== 'p') {
    stopPlay();
    runner.stop();
  }
  if (r.type !== 'chem' || (r.tab !== 'synapse' && r.tab !== 'medicine')) {
    stopStepperPlay();
    setHighlightedReceptor(null);
    syncSynapseStage();
  }
  setMode(r);
  setMobileSidebar(false);
  if (bottomSheet && prev.id !== r.id && bottomSheet.getState() === 'peek') {
    bottomSheet.snapTo('half');
  }

  if (r.type !== 'chem') {
    scene.setBody(false);
    scene.showChemical(null);
    if (lensLegendEl) lensLegendEl.hidden = true;
  }
  if (r.type !== 's' && stateLegendEl) {
    stateLegendEl.hidden = true;
  }

  if (r.type !== 'cell' || r.tab === 'lives') {
    if (cellInsetEl) cellInsetEl.hidden = true;
    // Leaving a cell for its home in the brain (or for the part you came from): shrink back into it.
    let to = null;
    if (prev.type === 'cell' && prev.tab !== 'lives') {
      const leaving = cellById.get(prev.id);
      if (r.type === 's' && leaving?.where?.includes(r.id)) to = r.id;
      else if (r.type === 'cell' && r.id === prev.id) to = leaving?.where?.[0];
    }
    scene.showCell(null, { to });
  }
  if (r.type !== 'cell' || prev.id !== r.id) {
    cellFireActive = (r.type === 'cell' && r.tab === 'fires');
  }

  const stageNoteEl = $('.stage-note');
  if (stageNoteEl) {
    if (r.type === 'cell') {
      const cell = cellById.get(r.id);
      stageNoteEl.textContent = cell?.size ? `${cell.size}. Procedural morphology.` : 'Shapes are simplified for explanation, not an anatomical atlas.';
    } else if (r.type === 'chem' && chemById.get(r.id)?.group === 'hormone') {
      stageNoteEl.textContent = 'Body view is schematic and compressed, not to anatomical scale.';
    } else {
      stageNoteEl.textContent = 'Shapes are simplified for explanation, not an anatomical atlas.';
    }
  }

  if (r.type === 'home') {
    clearScene('home');
    explainerEl.innerHTML = renderHome({ canAsk });
  } else if (r.type === 'chemhome') {
    clearScene('chemhome');
    explainerEl.innerHTML = renderChemHome();
  } else if (r.type === 'chem') {
    const chem = chemById.get(r.id);
    if (!chem) { location.hash = '#/chem'; return; }

    if (chem.group === 'hormone') {
      scene.setBody(true);
      scene.forceSlice(false);
      scene.setSpin(false);
      syncToolbar();

      const subIdx = (r.sub != null && r.sub !== '') ? parseInt(r.sub, 10) : null;
      const hormoneArcs = [];
      const axis = chem.axis || [];
      const feedback = chem.feedback || [];
      const allEndpoints = [...(chem.madeIn || [])];

      axis.forEach((step, idx) => {
        allEndpoints.push(step.from, step.to);
        const isActive = (r.tab === 'axis') ? (subIdx == null || subIdx === idx ? true : 'ambient') : 'ambient';
        hormoneArcs.push({
          from: step.from,
          to: step.to,
          style: (step.via === 'blood' || step.via === 'portal') ? 'blood' : undefined,
          color: chem.color,
          active: isActive,
          flow: 'forward',
        });
      });

      feedback.forEach((fb) => {
        allEndpoints.push(fb.from, ...(fb.to || []));
        for (const toId of (fb.to || [])) {
          hormoneArcs.push({
            from: fb.from,
            to: toId,
            style: 'blood',
            color: '#ff6b7d',
            active: r.tab === 'axis' ? (subIdx == null ? true : 'ambient') : 'ambient',
            flow: 'forward',
          });
        }
      });

      scene.showChemical(chemLensConfig(chem));
      scene.setArcs(hormoneArcs);

      const uniqueEndpoints = [...new Set(allEndpoints)];
      if (r.tab === 'axis' && subIdx != null && axis[subIdx]) {
        const step = axis[subIdx];
        scene.focus([step.from, step.to], { activity: true });
        fly([step.from, step.to], 'body', `chem:${chem.id}:${r.sub}`, { maxDist: 7.2 });
      } else {
        scene.focus(uniqueEndpoints, { activity: true });
        fly(uniqueEndpoints, 'body', `chem:${chem.id}:all`, { maxDist: 7.2 });
      }

      if (lensLegendEl) lensLegendEl.hidden = true;
    } else {
      scene.setBody(false);
      const tractsOnFn = (t) => {
        if (r.tab === 'tracts') return r.sub ? (t.id === r.sub ? 'on' : 'off') : 'on';
        if (r.tab === 'overview') return 'on';
        return 'ambient';
      };

      // Slice first: the fibre trees are built on whichever half is visible.
      scene.forceSlice(chem.group === 'modulator');
      scene.setSpin(false);
      syncToolbar();
      scene.showChemical(chemLensConfig(chem, { tractsOn: tractsOnFn }));
      scene.setArcs([]);
      const chemView = chem.group === 'modulator' ? 'medial' : 'left';

      if (r.tab === 'tracts' && r.sub) {
        const activeTract = (chem.tracts || []).find((t) => t.id === r.sub);
        const targets = activeTract ? [activeTract.from, ...(activeTract.to || [])] : (chem.madeIn || []);
        fly(targets, chemView, `chem:${chem.id}:${r.sub}`);
      } else if (r.tab === 'tracts' || r.tab === 'overview') {
        const allTargets = [...(chem.madeIn || [])];
        for (const t of chem.tracts || []) {
          if (t.from) allTargets.push(t.from);
          for (const tid of (t.to || [])) allTargets.push(tid);
        }
        fly([...new Set(allTargets)], chemView, `chem:${chem.id}:all`);
      } else {
        if (!state.flown.startsWith(`chem:${chem.id}`)) {
          const allTargets = [...(chem.madeIn || [])];
          for (const t of chem.tracts || []) {
            if (t.from) allTargets.push(t.from);
            for (const tid of (t.to || [])) allTargets.push(tid);
          }
          fly([...new Set(allTargets)], chemView, `chem:${chem.id}:all`);
        }
      }

      if (lensLegendEl) {
        const isSynapseView = (r.tab === 'synapse' || r.tab === 'medicine');
        lensLegendEl.hidden = isSynapseView;
        if (!isSynapseView) lensLegendEl.style.setProperty('--accent', chem.color);
      }
    }

    if (prev.type !== 'chem' || prev.id !== r.id) {
      setStepperStage(0);
      setHighlightedReceptor(null);
    }

    if ((r.tab === 'synapse' || r.tab === 'medicine') && r.sub && (r.sub !== prev.sub || prev.id !== r.id)) {
      const drug = (chem.drugs || []).find((d) => d.id === r.sub);
      if (drug) {
        setDrugMode(true);
        setStepperStage(stageForDrug(drug));
      }
    }

    explainerEl.innerHTML = renderChem(chem, r.tab, r.sub);
    syncSynapseStage();
    if (prev.type !== 'chem' || prev.id !== r.id) explainerEl.scrollTop = 0;
    if (r.tab === 'tracts' && r.sub) {
      const activeCard = explainerEl.querySelector(`.tract-card[data-tract="${r.sub}"]`);
      if (activeCard) activeCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else if (r.tab === 'axis' && r.sub != null) {
      const activeCard = explainerEl.querySelector(`.axis-card[data-step="${r.sub}"]`);
      if (activeCard) activeCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else if (r.tab === 'medicine' && r.sub) {
      const activeDrugCard = explainerEl.querySelector(`.drug-card[data-drug-card="${r.sub}"]`);
      if (activeDrugCard) activeDrugCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  } else if (r.type === 'cellhome') {
    clearScene('cellhome');
    explainerEl.innerHTML = renderCellHome();
  } else if (r.type === 'cell') {
    const cell = cellById.get(r.id);
    if (!cell) { location.hash = '#/cell'; return; }
    if (r.tab === 'lives') {
      if (cellInsetEl) cellInsetEl.hidden = true;
      scene.showCell(null);
      scene.focus(cell.where, { activity: true });
      scene.setArcs([]);
      scene.forceSlice(false);
      fly(cell.where, 'left', `cell:${cell.id}:lives`);
    } else {
      scene.setSpin(false);
      syncToolbar();
      renderCellInset(cell);
      // Arriving from a part (or from this cell's "where it lives" view): zoom in from that part.
      let from = null;
      if (prev.type === 's' && cell.where?.includes(prev.id)) from = prev.id;
      else if (prev.type === 'cell' && prev.id === cell.id && prev.tab === 'lives') from = cell.where?.[0];
      scene.showCell(cell, { fire: r.tab === 'fires' || cellFireActive, from });
    }
    explainerEl.innerHTML = renderCell(cell, r.tab, cellFireActive);
    if (prev.type !== 'cell' || prev.id !== r.id) explainerEl.scrollTop = 0;
  } else if (r.type === 's') {
    const s = byId.get(r.id);
    const lv = levels.find((l) => l.id === r.level);
    const activeState = (s.breaks?.states || []).find((st) => st.kind === r.state);

    if (activeState) {
      const role = roleForState(activeState);
      const ripple = (activeState.ripple || []).filter((rip) => byId.has(rip.id) || anchorById.has(rip.id));
      const parts = [{ id: s.id, role }, ...ripple];
      const context = [s.id, ...ripple.map((rip) => rip.id)];
      scene.paintSketch(parts, { context });

      const cutArcs = ripple
        .filter((rip) => rip.role === 'cut_off')
        .map((rip) => ({ ...arcFor(s.id, { id: rip.id, dir: 'out' }), active: false, color: '#7a8599' }));
      scene.setArcs(cutArcs);

      const hasSlice = Boolean(s.slice || ripple.some((rip) => byId.get(rip.id)?.slice));
      scene.forceSlice(hasSlice);

      const frameTargets = [s.id, ...ripple.map((rip) => rip.id)];
      fly(frameTargets, s.view, `${s.id}:state:${activeState.kind}`);

      if (stateLegendEl) {
        const roles = new Set(parts.map((p) => p.role));
        const entries = [];
        if (roles.has('more_active')) entries.push('Bright = busier');
        if (roles.has('less_active')) entries.push('Faint = quieter');
        if (roles.has('losing_cells')) entries.push('Barely visible = losing cells');
        if (roles.has('cut_off') || cutArcs.length) entries.push('Grey line = cut off');

        if (entries.length) {
          stateLegendEl.innerHTML = entries.map((txt) => `<span>${txt}</span>`).join('<span class="sep">·</span>');
          stateLegendEl.hidden = false;
        } else {
          stateLegendEl.hidden = true;
        }
      }
    } else {
      if (stateLegendEl) stateLegendEl.hidden = true;
      const conns = s.levels?.connects?.connections || [];
      const wiring = lv.scene === 'wiring';
      scene.focus([s.id], { context: wiring ? conns.map((c) => c.id) : [], activity: lv.scene === 'activity' });
      scene.setArcs(wiring ? conns.map((c) => arcFor(s.id, c)) : []);
      scene.forceSlice(!!s.slice);
      if (wiring) fly([s.id, ...conns.map((c) => c.id)], s.view, `${s.id}:wiring`);
      else fly([s.id], s.view, `${s.id}`);
    }
    explainerEl.innerHTML = renderStructure(s, r.level, sourceOf.get(s.id), r.state);
    if (prev.type !== 's' || prev.id !== r.id) explainerEl.scrollTop = 0;
    if (activeState && r.state !== prev.state) {
      explainerEl.querySelector('.breaks-section')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
  } else if (r.type === 'library' || r.type === 'labs') {
    clearScene(r.type);
    if (r.type === 'labs') {
      state.libFilter = 'labs';
    } else if (r.type === 'library' && prev.type === 'labs' && state.libFilter === 'labs') {
      state.libFilter = 'all';
    }
    syncLibraryView(state.libFilter || 'all');
    if (prev.type !== r.type) libraryEl.scrollTop = 0;
  } else if (r.type === 'p') {
    const p = pathways.find((q) => q.id === r.id);
    playStep(scene, playerDeps, p, r.step);
    runner.run(p.steps[r.step], { key: `${p.id}:${r.step}` });
    const isMobile = window.innerWidth <= 900;
    explainerEl.innerHTML = renderPathway(p, r.step, state.playing, { isMobile });
    if (prev.type !== 'p' || prev.id !== r.id) {
      if (r.step > 0 && !isMobile) {
        requestAnimationFrame(() => {
          const activeStepEl = explainerEl.querySelector(`.step[data-step="${r.step}"]`);
          if (activeStepEl) activeStepEl.scrollIntoView({ behavior: 'auto', block: 'start' });
        });
      } else {
        explainerEl.scrollTop = 0;
      }
    } else if (!isMobile) {
      requestAnimationFrame(() => {
        const activeStepEl = explainerEl.querySelector(`.step[data-step="${r.step}"]`);
        if (activeStepEl) activeStepEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  } else if (r.type === 'ask') {
    applyAsk(r);
  }
  if (['home', 's', 'chemhome', 'chem', 'cellhome', 'cell'].includes(r.type)) drawSidebar();
  syncToolbar();

  let viewTitle = 'Brain Explorer';
  if (r.type === 'home') viewTitle = 'Whole Brain Atlas';
  else if (r.type === 'chemhome') viewTitle = 'Chemicals Dictionary';
  else if (r.type === 'cellhome') viewTitle = 'Cells Dictionary';
  else if (r.type === 'library') viewTitle = 'Pathways Library';
  else if (r.type === 'labs') viewTitle = 'Interactive Labs';
  else if (r.type === 'ask') viewTitle = r.query ? `Ask: ${r.query}` : 'Ask Brain Explorer';
  else if (r.type === 's') viewTitle = byId.get(r.id)?.name || r.id;
  else if (r.type === 'chem') viewTitle = chemById.get(r.id)?.name || r.id;
  else if (r.type === 'cell') viewTitle = cellById.get(r.id)?.name || r.id;
  else if (r.type === 'p') viewTitle = pathways.find((q) => q.id === r.id)?.title || r.id;

  telemetry.pageView({
    path: location.hash || '#/',
    title: viewTitle,
    type: r.type,
    id: r.id || '',
    level: r.level || r.tab || (r.step != null ? String(r.step) : ''),
  });
}

async function submitChatQuestion(query) {
  const q = normalise(query);
  if (!q) return;

  if (!hasAiKey()) {
    state.chat.turns = [
      { role: 'user', text: q },
      { role: 'assistant', status: 'no_key' },
    ];
    clearScene('ask');
    explainerEl.innerHTML = renderChat(state.chat);
    explainerEl.scrollTop = 0;
    return;
  }

  state.chat.turns = [{ role: 'user', text: q }];
  state.chat.loading = true;
  state.chat.currentQuery = q;
  explainerEl.innerHTML = renderChat(state.chat);
  explainerEl.scrollTop = 0;

  const prevSpin = scene.spin;
  scene.setSpin(true);

  const messages = [{ role: 'user', content: q }];

  let result;
  try {
    result = await sendChat(messages);
  } catch (e) {
    reportError('ask.chat_request', e);
    result = { status: 'error' };
  } finally {
    scene.setSpin(prevSpin);
    syncToolbar();
    state.chat.loading = false;
    state.chat.currentQuery = '';
  }

  if (result.status === 'ok' && result.steps?.length > 0) {
    const turn = {
      role: 'assistant',
      status: 'ok',
      script: result,
      step: 0,
      generated: true,
    };
    state.chat.turns.push(turn);
    playStep(scene, playerDeps, result, 0);
  } else if (result.status === 'out_of_scope' || (result.status === 'ok' && (!result.steps || result.steps.length === 0))) {
    state.chat.turns.push({
      role: 'assistant',
      status: 'out_of_scope',
      title: result.title || 'Ask about how the brain works',
      summary: result.summary || 'Brain Explorer explores how the brain turns signals into thoughts, feelings, movements, and body responses in 3D. Try asking about a feeling, memory, or action.',
    });
    clearScene('ask');
  } else {
    state.chat.turns.push({
      role: 'assistant',
      status: result.status,
    });
  }

  explainerEl.innerHTML = renderChat(state.chat);
  explainerEl.scrollTop = explainerEl.scrollHeight;
}

function applyAsk(r) {
  const key = `ask:${r.query.toLowerCase()}`;
  if (!r.query) {
    if (state.chat.turns.length > 0) {
      const latest = state.chat.turns.filter((t) => t.role === 'assistant' && t.script).pop();
      if (latest) {
        playStep(scene, playerDeps, latest.script, latest.step || 0);
      } else {
        clearScene('ask');
      }
    } else {
      clearScene('ask');
    }
    explainerEl.innerHTML = renderChat(state.chat);
    return;
  }
  const hit = cached(r.query);
  if (hit) {
    explainerEl.innerHTML = renderAsk({ query: r.query, result: hit });
    if (hit.status === 'ok') showSketch(hit, key); else clearScene(key);
    return;
  }
  clearScene(key);
  explainerEl.innerHTML = renderAsk({ query: r.query, loading: true });
  ask(r.query).then((res) => {
    if (state.route.type !== 'ask' || state.route.query !== r.query) return;
    explainerEl.innerHTML = renderAsk({ query: r.query, result: res });
    if (res.status === 'ok') { state.flown = ''; showSketch(res, key); }
  }).catch((e) => {
    reportError('ask.request', e);
    if (state.route.type !== 'ask' || state.route.query !== r.query) return;
    explainerEl.innerHTML = renderAsk({ query: r.query, result: { status: 'error', query: r.query } });
  });
}


function drawSidebar() {
  const selected = state.route.type === 's' ? state.route.id
                 : state.route.type === 'chem' ? state.route.id
                 : state.route.type === 'cell' ? state.route.id
                 : null;
  renderSidebar(listEl, { dict: state.dict, selected, query: state.query });
  listEl.querySelector('.is-on')?.scrollIntoView({ block: 'nearest' });
}

// ---------------------------------------------------------------- pathway player
function stepTo(i) {
  const r = state.route;
  if (r.type !== 'p') return;
  const p = pathways.find((q) => q.id === r.id);
  const n = Math.min(Math.max(i, 0), p.steps.length - 1);
  location.hash = `#/p/${p.id}/${n}`;
}
function stopPlay() {
  if (timer) clearInterval(timer);
  timer = null;
  state.playing = false;
}
function togglePlay() {
  const r = state.route;
  if (r.type !== 'p') return;
  const p = pathways.find((q) => q.id === r.id);
  if (state.playing) { stopPlay(); apply(); return; }
  state.playing = true;
  if (r.step === p.steps.length - 1) stepTo(0); else apply();
  timer = setInterval(() => {
    const cur = state.route;
    if (cur.type !== 'p' || cur.step >= p.steps.length - 1) { stopPlay(); apply(); return; }
    stepTo(cur.step + 1);
  }, 5200);
}

// ---------------------------------------------------------------- events
window.addEventListener('hashchange', apply);

$('#search').addEventListener('input', (e) => { state.query = e.target.value; drawSidebar(); });
$('#search').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const first = listEl.querySelector('.item');
  if (first) {
    telemetry.event('search_sidebar', { query: state.query, destination: first.getAttribute('href') });
    location.hash = first.getAttribute('href');
  }
});

libraryEl.innerHTML = renderLibraryShell(state.libFilter || 'all');
libraryEl.addEventListener('click', (e) => {
  const btn = e.target.closest('.modes button[data-filter]');
  if (!btn) return;
  const filter = btn.dataset.filter || 'all';
  state.libFilter = filter;
  if (filter === 'labs' && location.hash !== '#/labs') {
    location.hash = '#/labs';
    return;
  }
  if (filter !== 'labs' && location.hash === '#/labs') {
    location.hash = '#/pathways';
    return;
  }
  syncLibraryView(filter);
});

explainerEl.addEventListener('submit', (e) => {
  const chatFormEl = e.target.closest('[data-chat-form]');
  if (chatFormEl) {
    e.preventDefault();
    const q = normalise(chatFormEl.elements.q?.value || '');
    if (q) {
      telemetry.event('ask_chat_query', { query: q });
      submitChatQuestion(q);
    }
    return;
  }
  const f = e.target.closest('[data-ask]');
  if (!f) return;
  e.preventDefault();
  const q = normalise(f.elements.q.value);
  if (q) {
    telemetry.event('ask_query', { query: q });
    location.hash = `#/ask/${encodeURIComponent(q)}`;
  }
});

function handleSynapseInteraction(e) {
  if (state.route.type !== 'chem') return false;

  const stageNavBtn = e.target.closest('[data-act="prev-stage"], [data-act="next-stage"]');
  if (stageNavBtn) {
    stopStepperPlay();
    setHighlightedReceptor(null);
    const cur = getStepperStage();
    const d = stageNavBtn.dataset.act === 'next-stage' ? 1 : -1;
    const nextStage = Math.min(Math.max(cur + d, 0), 4);
    setStepperStage(nextStage);
    syncSynapseStage();
    return true;
  }

  const stageBtn = e.target.closest('[data-stage]');
  if (stageBtn) {
    stopStepperPlay();
    setHighlightedReceptor(null);
    const stageNum = Number(stageBtn.dataset.stage);
    setStepperStage(stageNum);
    syncSynapseStage();
    return true;
  }

  const drugModeBtn = e.target.closest('[data-drug-mode]');
  if (drugModeBtn) {
    const isAct = drugModeBtn.dataset.drugMode === 'active';
    setDrugMode(isAct);
    syncSynapseStage();
    return true;
  }

  const playStepperBtn = e.target.closest('[data-play-stepper]');
  if (playStepperBtn) {
    toggleStepperPlay(() => {
      syncSynapseStage();
    });
    syncSynapseStage();
    return true;
  }

  const synRec = e.target.closest('.syn-receptor[data-receptor]');
  if (synRec) {
    setStepperStage(3);
    const recId = synRec.dataset.receptor;
    const isAlreadyHi = getHighlightedReceptor() === recId;
    setHighlightedReceptor(isAlreadyHi ? null : recId);
    syncSynapseStage();
    if (!isAlreadyHi) {
      const targetCard = explainerEl.querySelector(`.receptor-card[data-receptor-card="${recId}"]`);
      if (targetCard) targetCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    return true;
  }

  const recChip = e.target.closest('[data-receptor-chip]');
  if (recChip) {
    const recId = recChip.dataset.receptorChip;
    const isAlreadyHi = getHighlightedReceptor() === recId;
    setHighlightedReceptor(isAlreadyHi ? null : recId);
    syncSynapseStage();
    if (!isAlreadyHi) {
      const targetCard = explainerEl.querySelector(`.receptor-card[data-receptor-card="${recId}"]`);
      if (targetCard) targetCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    return true;
  }

  return false;
}

if (synapseStageEl) {
  synapseStageEl.addEventListener('click', (e) => {
    handleSynapseInteraction(e);
  });

  // Mobile swipe down gesture to collapse reading sheet and expand synapse theater to full height
  let synTouchStartY = 0;
  let synTouchStartX = 0;
  synapseStageEl.addEventListener('touchstart', (e) => {
    if (window.innerWidth > 860) return;
    const touch = e.touches[0];
    synTouchStartY = touch.clientY;
    synTouchStartX = touch.clientX;
  }, { passive: true });

  synapseStageEl.addEventListener('touchend', (e) => {
    if (window.innerWidth > 860) return;
    const touch = e.changedTouches[0];
    const diffY = touch.clientY - synTouchStartY;
    const diffX = touch.clientX - synTouchStartX;
    if (diffY > 44 && Math.abs(diffX) < 45) {
      const theater = synapseStageEl.querySelector('.synapse-theater');
      if (!theater || theater.scrollTop <= 4) {
        if (bottomSheet && bottomSheet.getState() === 'half') {
          bottomSheet.snapTo('peek');
        }
      }
    }
  }, { passive: true });
}

explainerEl.addEventListener('click', (e) => {
  const rung = e.target.closest('.rung');
  if (rung && state.route.type === 's') {
    location.hash = `#/s/${state.route.id}/${rung.dataset.level}`;
    return;
  }

  // Chat actions
  const starter = e.target.closest('[data-chat-starter]')?.dataset.chatStarter;
  if (starter) {
    telemetry.event('ask_chat_starter', { query: starter });
    submitChatQuestion(starter);
    return;
  }
  const followup = e.target.closest('[data-chat-followup]')?.dataset.chatFollowup;
  if (followup) {
    telemetry.event('ask_chat_followup', { query: followup });
    submitChatQuestion(followup);
    return;
  }
  const openKeyBtn = e.target.closest('[data-chat-act="open-key-modal"]');
  if (openKeyBtn) {
    openByokDialog();
    return;
  }
  const newChatBtn = e.target.closest('[data-chat-act="new-chat"]');
  if (newChatBtn) {
    state.chat = { turns: [], loading: false, currentQuery: '' };
    clearScene('ask');
    explainerEl.innerHTML = renderChat(state.chat);
    explainerEl.querySelector('input[name="q"]')?.focus();
    return;
  }
  const copyBtn = e.target.closest('[data-chat-act="copy-pathway"]');
  if (copyBtn) {
    const turnIdx = Number(copyBtn.dataset.turn);
    const turn = state.chat.turns[turnIdx];
    if (turn?.script) {
      const span = copyBtn.querySelector('span');
      const orig = span?.textContent || '';
      const fail = (e) => {
        reportError('ask.copy_pathway', e);
        if (span) span.textContent = 'Copy failed';
        setTimeout(() => { if (span) span.textContent = orig; }, 2000);
      };
      if (!navigator.clipboard?.writeText) {
        fail(new Error('Clipboard API unavailable'));
      } else {
        navigator.clipboard.writeText(scriptToPathwayJs(turn.script)).then(() => {
          if (span) {
            span.textContent = 'Copied!';
            copyBtn.classList.add('is-copied');
            setTimeout(() => { span.textContent = orig; copyBtn.classList.remove('is-copied'); }, 2000);
          }
        }).catch(fail);
      }
    }
    return;
  }
  const chatAct = e.target.closest('[data-chat-act]')?.dataset.chatAct;
  if (chatAct === 'prev' || chatAct === 'next') {
    const turnIdx = Number(e.target.closest('[data-chat-act]').dataset.turn);
    const turn = state.chat.turns[turnIdx];
    if (turn?.script?.steps?.length) {
      const d = chatAct === 'next' ? 1 : -1;
      const nextStep = Math.min(Math.max((turn.step || 0) + d, 0), turn.script.steps.length - 1);
      turn.step = nextStep;
      playStep(scene, playerDeps, turn.script, nextStep);
      explainerEl.innerHTML = renderChat(state.chat);
    }
    return;
  }
  const chatStepHead = e.target.closest('[data-chat-step]');
  if (chatStepHead) {
    const stepIdx = Number(chatStepHead.dataset.chatStep);
    const turnIdx = Number(chatStepHead.dataset.turn);
    const turn = state.chat.turns[turnIdx];
    if (turn?.script?.steps?.length) {
      turn.step = stepIdx;
      playStep(scene, playerDeps, turn.script, stepIdx);
      explainerEl.innerHTML = renderChat(state.chat);
    }
    return;
  }

  const checkChoice = e.target.closest('.check-choice');
  if (checkChoice) {
    if (checkChoice.disabled) return;
    const card = checkChoice.closest('.check-card');
    if (card) {
      const choiceIdx = Number(checkChoice.dataset.choice);
      const ans = Number(card.dataset.checkAnswer);
      let feedback = [];
      try { feedback = JSON.parse(card.dataset.feedback || '[]'); } catch {}
      const fbEl = card.querySelector('.check-feedback');
      const nextEl = card.querySelector('.check-next');
      const revealEl = card.querySelector('.check-reveal');
      const skipEl = card.querySelector('.check-skip');
      if (choiceIdx === ans) {
        card.querySelectorAll('.check-choice').forEach((btn) => {
          btn.disabled = true;
        });
        checkChoice.classList.add('is-chosen', 'is-correct');
        if (fbEl) {
          fbEl.textContent = feedback[choiceIdx] || 'Correct.';
          fbEl.classList.add('is-correct');
          fbEl.classList.remove('is-wrong');
          fbEl.hidden = false;
        }
        if (nextEl) nextEl.hidden = false;
        if (revealEl) revealEl.hidden = true;
        if (skipEl) skipEl.hidden = true;
      } else {
        checkChoice.disabled = true;
        checkChoice.classList.add('is-chosen', 'is-wrong');
        if (fbEl) {
          fbEl.textContent = feedback[choiceIdx] || 'Not quite. Try another option.';
          fbEl.classList.add('is-wrong');
          fbEl.classList.remove('is-correct');
          fbEl.hidden = false;
        }
        if (revealEl) revealEl.hidden = false;
      }
    }
    return;
  }

  const checkReveal = e.target.closest('[data-check-reveal]');
  if (checkReveal) {
    const card = checkReveal.closest('.check-card');
    if (card) {
      const ans = Number(card.dataset.checkAnswer);
      let feedback = [];
      try { feedback = JSON.parse(card.dataset.feedback || '[]'); } catch {}
      card.querySelectorAll('.check-choice').forEach((btn, i) => {
        btn.disabled = true;
        if (i === ans) btn.classList.add('is-correct', 'is-revealed');
      });
      const fbEl = card.querySelector('.check-feedback');
      if (fbEl) {
        fbEl.textContent = feedback[ans] || '';
        fbEl.classList.add('is-correct');
        fbEl.classList.remove('is-wrong');
        fbEl.hidden = false;
      }
      const nextEl = card.querySelector('.check-next');
      const skipEl = card.querySelector('.check-skip');
      if (nextEl) nextEl.hidden = false;
      checkReveal.hidden = true;
      if (skipEl) skipEl.hidden = true;
    }
    return;
  }

  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'prev') stepTo(state.route.step - 1);
  if (act === 'next') stepTo(state.route.step + 1);
  if (act === 'play') togglePlay();
  const trackStep = e.target.closest('.pl-track [data-step], .lab-progress-track [data-step]');
  if (trackStep) { stopPlay(); stepTo(Number(trackStep.dataset.step)); }
  const head = e.target.closest('.step-head[data-step]');
  if (head && state.route.type === 'p') { stopPlay(); stepTo(Number(head.dataset.step)); }
  if (handleSynapseInteraction(e)) return;

  const recCard = e.target.closest('.receptor-card[data-receptor-card]');
  if (recCard && state.route.type === 'chem' && !e.target.closest('a')) {
    setStepperStage(3);
    const recId = recCard.dataset.receptorCard;
    const isAlreadyHi = getHighlightedReceptor() === recId;
    setHighlightedReceptor(isAlreadyHi ? null : recId);
    syncSynapseStage();
    return;
  }

  const drugCard = e.target.closest('.drug-card[data-drug-card]');
  if (drugCard && state.route.type === 'chem') {
    const resetLink = e.target.closest('a.drug-reset-link');
    if (resetLink) return;
    const drugId = drugCard.dataset.drugCard;
    if (drugId) {
      e.preventDefault();
      const isAlreadyOn = state.route.sub === drugId;
      location.hash = isAlreadyOn
        ? `#/chem/${state.route.id}/medicine`
        : `#/chem/${state.route.id}/medicine/${drugId}`;
      return;
    }
  }
  if (act === 'cell-fire' && state.route.type === 'cell') {
    cellFireActive = !cellFireActive;
    scene.setCellFire(cellFireActive);
    const cell = cellById.get(state.route.id);
    if (cell) {
      explainerEl.innerHTML = renderCell(cell, state.route.tab, cellFireActive);
    }
    return;
  }
});

// Glossary tooltips
function showTip(el) {
  if (!tipEl || !el) return;
  const g = findTerm(el.dataset.term);
  if (!g) return;
  const title = g.term.charAt(0).toUpperCase() + g.term.slice(1);
  const parts = g.def.split('\n\n');
  const defHtml = `<p class="tip-def">${esc(parts[0])}</p>`;
  const etymHtml = parts[1] ? `<p class="tip-origin">${esc(parts[1])}</p>` : '';
  tipEl.innerHTML = `<strong>${esc(title)}</strong>${defHtml}${etymHtml}`;
  const r = el.getBoundingClientRect();
  tipEl.classList.add('is-on');
  const w = tipEl.offsetWidth;
  const h = tipEl.offsetHeight;
  const left = Math.min(window.innerWidth - w - 12, Math.max(12, r.left + r.width / 2 - w / 2));
  const above = r.top - h - 10;
  const top = above > 8 ? above : Math.min(window.innerHeight - h - 12, r.bottom + 10);
  tipEl.style.transform = `translate(${left}px, ${top}px)`;
}
document.addEventListener('mouseover', (e) => {
  const t = e.target.closest('.term');
  if (t) showTip(t);
  const recCard = e.target.closest('.receptor-card[data-receptor-card]');
  if (recCard && synapseStageEl && !synapseStageEl.hidden) {
    const synRec = synapseStageEl.querySelector(`.syn-receptor[data-receptor="${recCard.dataset.receptorCard}"]`);
    if (synRec) synRec.classList.add('is-hi');
  }
});
document.addEventListener('mouseout', (e) => {
  const t = e.target.closest('.term');
  if (t && !t.contains(e.relatedTarget)) {
    tipEl.classList.remove('is-on');
  }
  const recCard = e.target.closest('.receptor-card[data-receptor-card]');
  if (recCard && synapseStageEl && !synapseStageEl.hidden) {
    const recId = recCard.dataset.receptorCard;
    if (getHighlightedReceptor() !== recId) {
      const synRec = synapseStageEl.querySelector(`.syn-receptor[data-receptor="${recId}"]`);
      if (synRec) synRec.classList.remove('is-hi');
    }
  }
});
document.addEventListener('focusin', (e) => {
  const t = e.target.closest('.term');
  if (t) showTip(t);
});
document.addEventListener('focusout', (e) => {
  const t = e.target.closest('.term');
  if (t && !t.contains(e.relatedTarget)) {
    tipEl.classList.remove('is-on');
  }
});
window.addEventListener('scroll', () => tipEl.classList.remove('is-on'), { passive: true });
explainerEl.addEventListener('scroll', () => tipEl.classList.remove('is-on'), { passive: true });

// Hover previews in 3D stage from sidebar items, chips, and cross-links
function getStructureHoverId(target) {
  if (!target || typeof target.closest !== 'function') return null;
  const el = target.closest('.item[data-id], .chip[href^="#/s/"], .xref[href^="#/s/"]');
  if (!el) return null;
  const href = el.getAttribute('href') || '';
  const match = href.match(/^#\/s\/([^/?#]+)/);
  if (match && scene.has(match[1])) return match[1];
  if (el.dataset.id && scene.has(el.dataset.id)) return el.dataset.id;
  return null;
}

function bindHoverPreview(container) {
  container.addEventListener('mouseover', (e) => {
    const id = getStructureHoverId(e.target);
    const prevId = getStructureHoverId(e.relatedTarget);
    if (id && id !== prevId) {
      scene.previewHover(id);
    }
  });
  container.addEventListener('mouseout', (e) => {
    const id = getStructureHoverId(e.target);
    const nextId = getStructureHoverId(e.relatedTarget);
    if (id && id !== nextId) {
      scene.previewHover(nextId || null);
    }
  });
  container.addEventListener('pointerleave', () => scene.previewHover(null));
}
bindHoverPreview(listEl);
bindHoverPreview(explainerEl);

// Toolbar
const toolbar = $('#toolbar');
toolbar.innerHTML = `
  <button class="tb" data-tool="reset">${icon('reset')}<span>Reset</span></button>
  <button class="tb" data-tool="slice">${icon('slice')}<span>Slice</span></button>
  <button class="tb" data-tool="spin">${icon('spin')}<span>Spin</span></button>`;
function syncToolbar() {
  toolbar.querySelector('[data-tool="slice"]').classList.toggle('is-on', scene.slice);
  toolbar.querySelector('[data-tool="spin"]').classList.toggle('is-on', scene.spin);
}
toolbar.addEventListener('click', (e) => {
  const t = e.target.closest('[data-tool]')?.dataset.tool;
  if (t === 'reset') {
    state.flown = '';
    const type = state.route.type;
    if ((type === 'home' || type === 's') && location.hash && location.hash !== '#/') location.hash = '#/';
    else apply();
  }
  if (t === 'slice') scene.setSlice(!scene.slice);
  if (t === 'spin') scene.setSpin(!scene.spin);
  syncToolbar();
});
$('#brain').addEventListener('pointerdown', () => setTimeout(syncToolbar, 0));
$('#search-icon').innerHTML = icon('search', 16);

// Keyboard: ↑/↓ move through parts/chemicals/cells (or steps), ←/→ change level/tab
function orderedIds() {
  const out = [];
  for (const g of groups) {
    const inGroup = structures.filter((s) => s.group === g.id);
    const walk = (s) => { out.push(s.id); inGroup.filter((c) => c.parent === s.id).forEach(walk); };
    inGroup.filter((s) => !s.parent || !inGroup.some((p) => p.id === s.parent)).forEach(walk);
  }
  return out;
}

function orderedChemIds() {
  const out = [];
  for (const g of chemicalGroups) {
    chemicals.filter((c) => c.group === g.id).forEach((c) => out.push(c.id));
  }
  return out;
}

function orderedCellIds() {
  const out = [];
  for (const g of cellGroups) {
    cells.filter((c) => c.group === g.id).forEach((c) => out.push(c.id));
  }
  return out;
}


window.addEventListener('keydown', (e) => {
  if (e.target.matches('input, textarea') || e.metaKey || e.ctrlKey || e.altKey) return;
  if ((e.key === 'k' || e.key === 'K') && runner.isDockOpen()) {
    e.preventDefault();
    runner.togglePlay();
    return;
  }
  if ((e.key === 't' || e.key === 'T') && runner.isDockOpen()) {
    e.preventDefault();
    runner.runTrial();
    return;
  }
  const r = state.route;
  if (r.type === 'chem' && (r.tab === 'synapse' || r.tab === 'medicine')) {
    if (['1', '2', '3', '4', '5'].includes(e.key)) {
      e.preventDefault();
      stopStepperPlay();
      setHighlightedReceptor(null);
      setStepperStage(Number(e.key) - 1);
      syncSynapseStage();
      return;
    }
    if (e.key === ' ') {
      e.preventDefault();
      toggleStepperPlay(() => {
        syncSynapseStage();
      });
      syncSynapseStage();
      return;
    }
  }
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && ['home', 's', 'p', 'chem', 'chemhome', 'cell', 'cellhome'].includes(r.type)) {
    e.preventDefault();
    const d = e.key === 'ArrowDown' ? 1 : -1;
    if (r.type === 'p') { stopPlay(); stepTo(r.step + d); return; }
    if (r.type === 'chem' || r.type === 'chemhome') {
      const ids = orderedChemIds();
      if (!ids.length) return;
      const i = r.type === 'chem' ? ids.indexOf(r.id) : -1;
      const next = ids[(i + d + ids.length) % ids.length];
      location.hash = `#/chem/${next}/${r.type === 'chem' ? r.tab : 'overview'}`;
      return;
    }
    if (r.type === 'cell' || r.type === 'cellhome') {
      const ids = orderedCellIds();
      if (!ids.length) return;
      const i = r.type === 'cell' ? ids.indexOf(r.id) : -1;
      const next = ids[(i + d + ids.length) % ids.length];
      location.hash = `#/cell/${next}/${r.type === 'cell' ? r.tab : 'shape'}`;
      return;
    }
    const ids = orderedIds();
    const i = r.type === 's' ? ids.indexOf(r.id) : -1;
    const next = ids[(i + d + ids.length) % ids.length];
    location.hash = `#/s/${next}/${r.type === 's' ? r.level : levels[0].id}`;
  }
  if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && r.type === 's') {
    e.preventDefault();
    const i = levels.findIndex((l) => l.id === r.level);
    const n = Math.min(Math.max(i + (e.key === 'ArrowRight' ? 1 : -1), 0), levels.length - 1);
    location.hash = `#/s/${r.id}/${levels[n].id}`;
  }
  if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && r.type === 'chem') {
    e.preventDefault();
    const c = chemById.get(r.id);
    const tabs = getChemTabs(c).map((t) => t.id);
    const i = tabs.indexOf(r.tab);
    const n = Math.min(Math.max((i === -1 ? 0 : i) + (e.key === 'ArrowRight' ? 1 : -1), 0), tabs.length - 1);
    location.hash = `#/chem/${r.id}/${tabs[n]}`;
  }
  if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && r.type === 'cell') {
    e.preventDefault();
    const c = cellById.get(r.id);
    const tabs = getCellTabs(c).map((t) => t.id);
    const i = tabs.indexOf(r.tab);
    const n = Math.min(Math.max((i === -1 ? 0 : i) + (e.key === 'ArrowRight' ? 1 : -1), 0), tabs.length - 1);
    location.hash = `#/cell/${r.id}/${tabs[n]}`;
  }
  if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === ' ') && r.type === 'ask' && !r.query) {
    const latest = state.chat.turns.filter((t) => t.role === 'assistant' && t.script).pop();
    if (latest && latest.script?.steps?.length) {
      e.preventDefault();
      const d = (e.key === 'ArrowRight' || e.key === ' ') ? 1 : -1;
      const nextStep = Math.min(Math.max((latest.step || 0) + d, 0), latest.script.steps.length - 1);
      if (nextStep !== latest.step) {
        latest.step = nextStep;
        playStep(scene, playerDeps, latest.script, nextStep);
        explainerEl.innerHTML = renderChat(state.chat);
      }
    }
  }
  if (e.key === 'Escape') {
    if (byokDialog?.open) {
      byokDialog.close();
      return;
    }
    const aboutDialog = $('#about-dialog');
    if (aboutDialog?.open) {
      aboutDialog.close();
      return;
    }
    if (r.type === 'p') {
      const isLab = pathways.find((q) => q.id === r.id)?.category === 'labs';
      location.hash = isLab ? '#/labs' : '#/pathways';
    }
    else if (r.type === 'labs') location.hash = '#/';
    else if (r.type === 'ask' && r.query) location.hash = '#/ask';
    else if (r.type === 'ask' && state.chat.turns.length > 0) {
      state.chat = { turns: [], loading: false, currentQuery: '' };
      clearScene('ask');
      explainerEl.innerHTML = renderChat(state.chat);
    }
    else if (r.type === 's' && r.state) location.hash = `#/s/${r.id}/${r.level}`;
    else if (r.type === 'chem') location.hash = '#/chem';
    else if (r.type === 'cell') location.hash = '#/cell';
    else if (r.type === 'chemhome' || r.type === 'cellhome') location.hash = '#/';
    else if (r.type !== 'home') location.hash = '#/';
  }
  if (e.key === ' ' && r.type === 'p') { e.preventDefault(); togglePlay(); }
});

// AI key dialog wiring
const byokDialog = $('#byok-dialog');
const byokForm = $('#byok-form');
const byokClearBtn = $('#byok-clear-btn');
let currentProviderChoice = 'azure';

function syncProviderFields() {
  if (!byokDialog) return;
  byokDialog.querySelectorAll('[data-provider-choice]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.providerChoice === currentProviderChoice);
  });
  byokDialog.querySelectorAll('[data-provider-field]').forEach((field) => {
    const forProvider = field.dataset.providerField;
    field.style.display = forProvider === currentProviderChoice ? '' : 'none';
  });
  const keyInput = $('#byok-key');
  if (keyInput) {
    keyInput.placeholder = currentProviderChoice === 'azure' ? 'Paste your Azure API key' : 'sk-...';
  }
}

function openByokDialog() {
  if (!byokDialog) return;
  const cfg = getAiConfig() || {};
  currentProviderChoice = cfg.provider || 'azure';
  syncProviderFields();

  const endpointInput = $('#byok-endpoint');
  const keyInput = $('#byok-key');
  const deploymentInput = $('#byok-deployment');
  const versionInput = $('#byok-version');
  const modelInput = $('#byok-model');
  const rememberInput = $('#byok-remember');

  if (endpointInput) endpointInput.value = cfg.endpoint || '';
  if (keyInput) keyInput.value = cfg.apiKey || '';
  if (deploymentInput) deploymentInput.value = cfg.deployment || '';
  if (versionInput) versionInput.value = cfg.apiVersion || '';
  if (modelInput) modelInput.value = cfg.model || '';
  if (rememberInput) rememberInput.checked = Boolean(cfg.remember);

  if (byokClearBtn) {
    byokClearBtn.style.display = cfg.apiKey ? '' : 'none';
  }

  byokDialog.showModal();
}

if (byokDialog) {
  byokDialog.addEventListener('click', (e) => {
    if (e.target === byokDialog || e.target.closest('[data-close-byok]')) {
      byokDialog.close();
    }
    const provBtn = e.target.closest('[data-provider-choice]');
    if (provBtn) {
      currentProviderChoice = provBtn.dataset.providerChoice;
      syncProviderFields();
    }
  });

  if (byokForm) {
    byokForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const apiKey = $('#byok-key')?.value.trim();
      if (!apiKey) return;

      const newCfg = {
        provider: currentProviderChoice,
        apiKey,
      };

      if (currentProviderChoice === 'azure') {
        newCfg.endpoint = $('#byok-endpoint')?.value.trim();
        newCfg.deployment = $('#byok-deployment')?.value.trim() || 'gpt-5.6-luna';
        newCfg.apiVersion = $('#byok-version')?.value.trim() || '2025-04-01-preview';
      } else {
        newCfg.model = $('#byok-model')?.value.trim() || 'gpt-4o-mini';
      }

      saveAiConfig(newCfg, Boolean($('#byok-remember')?.checked));
      byokDialog.close();

      if (state.route.type === 'ask') {
        explainerEl.innerHTML = renderChat(state.chat);
      }
    });
  }

  if (byokClearBtn) {
    byokClearBtn.addEventListener('click', () => {
      clearAiConfig();
      byokDialog.close();
      if (state.route.type === 'ask') {
        explainerEl.innerHTML = renderChat(state.chat);
      }
    });
  }
}

// About dialog wiring
const aboutBtn = $('#about-btn');
const aboutDialog = $('#about-dialog');
if (aboutBtn && aboutDialog) {
  aboutBtn.addEventListener('click', () => {
    aboutDialog.showModal();
    telemetry.event('about_open');
  });
  aboutDialog.addEventListener('click', (e) => {
    if (e.target === aboutDialog || e.target.closest('[data-close-about]')) {
      aboutDialog.close();
    }
  });
}


if (sidebarToggleBtn) {
  sidebarToggleBtn.addEventListener('click', () => {
    const isOpen = sidebarEl?.classList.contains('is-open');
    setMobileSidebar(!isOpen);
  });
}

if (sidebarBackdrop) {
  sidebarBackdrop.addEventListener('click', () => {
    setMobileSidebar(false);
  });
}

// Mobile swipe gesture for guided tour story card
let touchStartX = 0;
let touchStartY = 0;

explainerEl.addEventListener('touchstart', (e) => {
  if (state.route.type !== 'p' || window.innerWidth > 900) return;
  const touch = e.touches[0];
  touchStartX = touch.clientX;
  touchStartY = touch.clientY;
}, { passive: true });

explainerEl.addEventListener('touchend', (e) => {
  if (state.route.type !== 'p' || window.innerWidth > 900) return;
  const touch = e.changedTouches[0];
  const diffX = touch.clientX - touchStartX;
  const diffY = touch.clientY - touchStartY;
  if (Math.abs(diffX) > 48 && Math.abs(diffY) < 45) {
    if (diffX < 0) {
      stepTo(state.route.step + 1);
    } else {
      stepTo(state.route.step - 1);
    }
  }
}, { passive: true });

let prevWasMobile = window.innerWidth <= 900;
window.addEventListener('resize', () => {
  const nowMobile = window.innerWidth <= 900;
  if (nowMobile !== prevWasMobile) {
    prevWasMobile = nowMobile;
    if (state.route.type === 'p') {
      const p = pathways.find((q) => q.id === state.route.id);
      if (p) {
        runner.run(p.steps[state.route.step], { key: `${p.id}:${state.route.step}` });
        explainerEl.innerHTML = renderPathway(p, state.route.step, state.playing, { isMobile: nowMobile });
      }
    }
  }
});

apply();
syncToolbar();

// Register PWA service worker for mobile installability and offline shell
if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
  if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
    navigator.serviceWorker.getRegistrations().then((registrations) => {
      for (const reg of registrations) {
        reg.unregister();
      }
    }).catch((e) => reportError('service_worker.cleanup', e));
    if ('caches' in window) {
      caches.keys().then((keys) => {
        for (const k of keys) {
          caches.delete(k);
        }
      }).catch((e) => reportError('service_worker.cleanup', e));
    }
  } else {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch((e) => reportError('service_worker.register', e));
    });
  }
}

