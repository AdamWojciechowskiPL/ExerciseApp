import { state } from '../state.js';
import { focus } from '../dom.js';
import { bodyFigureSvg, getExerciseProfile, workKindClass } from './exerciseProfile.js';

export function fitText(element) {
    if (!element) return;
    element.style.fontSize = '';
    requestAnimationFrame(() => {
        if (element.scrollWidth > element.offsetWidth) {
            const style = window.getComputedStyle(element);
            const currentSize = parseFloat(style.fontSize);
            const ratio = element.offsetWidth / element.scrollWidth;
            const newSize = Math.max(currentSize * ratio * 0.95, 12);
            element.style.fontSize = `${newSize}px`;
        }
    });
}

const SMALLEST_NEXT_FONT = 10;

/** Nazwa następnego ćwiczenia ma się zmieścić obok ikon w całości: najpierw mniejszą czcionką, potem w dwóch wierszach. */
export function fitNextUp() {
    const name = focus.nextExerciseName;
    const row = name?.closest('.focus-next-up');
    if (!row) return;
    row.classList.remove('two-lines');
    row.style.removeProperty('--next-font-size');
    requestAnimationFrame(() => {
        const isTooWide = () => name.scrollWidth > name.clientWidth;
        let size = parseFloat(window.getComputedStyle(name).fontSize);
        while (isTooWide() && size > SMALLEST_NEXT_FONT) {
            size = Math.max(SMALLEST_NEXT_FONT, size - 0.5);
            row.style.setProperty('--next-font-size', `${size}px`);
        }
        row.classList.toggle('two-lines', isTooWide());
    });
}

export function updateTrainingHeaderControls(index) {
    if (focus.ttsIcon) {
        const useEl = focus.ttsIcon.querySelector('use');
        if (useEl) {
            useEl.setAttribute('href', state.tts.isSoundOn ? '#icon-sound-on' : '#icon-sound-off');
        }
    }

    if (!focus.prevStepBtn) return;

    const isFirst = index === 0;
    focus.prevStepBtn.disabled = isFirst;
    focus.prevStepBtn.style.opacity = isFirst ? '0.3' : '1';
    focus.prevStepBtn.style.pointerEvents = isFirst ? 'none' : 'auto';
}

export function updatePauseButtonState() {
    if (state.isPaused) {
        state.lastPauseStartTime = Date.now();
        if (focus.pauseResumeBtn) {
            focus.pauseResumeBtn.innerHTML = '<svg><use href="#icon-play"/></svg>';
            focus.pauseResumeBtn.classList.add('paused-state');
            focus.pauseResumeBtn.classList.remove('hidden');
        }
        if (focus.timerDisplay) focus.timerDisplay.style.opacity = '0.5';
        return;
    }

    if (focus.pauseResumeBtn) {
        focus.pauseResumeBtn.innerHTML = '<svg><use href="#icon-pause"/></svg>';
        focus.pauseResumeBtn.classList.remove('paused-state');
        focus.pauseResumeBtn.classList.remove('hidden');
    }
    if (focus.timerDisplay) focus.timerDisplay.style.opacity = '1';
}

/** Faza treningu decyduje o grubości odcinka. */
function phaseOf(sectionName) {
    const name = (sectionName || '').toLowerCase();
    if (name.includes('rozgrzewka') || name.includes('warmup') || name.includes('start')) return 'warmup';
    if (name.includes('schłodzenie') || name.includes('cooldown') || name.includes('koniec')) return 'cooldown';
    return 'main';
}

/** Kolejne serie tego samego ćwiczenia tworzą jedną grupę na pasku. */
function groupStepsByExercise(steps) {
    const groups = [];
    steps.forEach((step, index) => {
        if (!step.isWork) return;
        const key = `${step.sectionName}|${step.exerciseId || step.id}`;
        const last = groups[groups.length - 1];
        if (last?.key === key) last.indexes.push(index);
        else groups.push({ key, step, indexes: [index] });
    });
    return groups;
}

export function initProgressBar() {
    if (!focus.progressContainer) return;

    let previousPhase = null;
    focus.progressContainer.innerHTML = groupStepsByExercise(state.flatExercises).map(({ step, indexes }) => {
        const { zones, kind } = getExerciseProfile(step);
        const phase = phaseOf(step.sectionName);
        const startsPhase = previousPhase !== null && phase !== previousPhase;
        previousPhase = phase;
        const segments = indexes
            .map((index) => `<div class="progress-segment" data-real-index="${index}"></div>`)
            .join('');
        return `<div class="progress-group phase-${phase} ${workKindClass(kind)}${startsPhase ? ' phase-start' : ''}" style="flex-grow:${indexes.length}">
            <div class="progress-segments">${segments}</div>
            ${bodyFigureSvg(zones)}
        </div>`;
    }).join('');
}

export function updateProgressBar() {
    if (!focus.progressContainer) return;

    const currentIndex = state.currentExerciseIndex;
    const isRest = !state.flatExercises[currentIndex]?.isWork;
    const targetIndex = state.flatExercises.findIndex((step, index) => index >= currentIndex && step.isWork);

    focus.progressContainer.querySelectorAll('.progress-segment').forEach((segment) => {
        const index = parseInt(segment.dataset.realIndex, 10);
        segment.classList.remove('completed', 'active', 'rest-pulse', 'paused-active');
        if (index < currentIndex) segment.classList.add('completed');
        else if (index === currentIndex) segment.classList.add(state.isPaused ? 'paused-active' : 'active');
        else if (isRest && index === targetIndex && !state.isPaused) segment.classList.add('rest-pulse');
    });

    focus.progressContainer.querySelectorAll('.progress-group').forEach((group) => {
        group.classList.toggle('current', !!group.querySelector(`[data-real-index="${targetIndex}"]`));
    });
}
