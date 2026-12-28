import {Chess} from './vendor/chess.mjs';
import {uci} from './core.mjs';
import {UciEngine} from './engine.mjs';
import {PracticeBoard} from './practice-board.mjs';
import {drills, lessons} from './study-data.mjs';

const collections = {lessons, drills};
const labels = {lessons:'Уроки', drills:'Эндшпили'};
const pieces = {K:'Кр', Q:'Ф', R:'Л', B:'С', N:'К'};
const storageKey = 'study.completed.v1';
const blockedText = 'Дождись завершения записи, распознавания или анализа партии.';

function russianMove(san) {
    return san.replace(/[KQRBN]/g, piece => pieces[piece]);
}

function resultOfDrill(chess, item, lastMove) {
    if (chess.isCheckmate()) {
        const won = chess.turn() !== item.player;
        const success = won && item.goal !== 'draw';
        const text = won ? 'Мат. Победа.' : 'Мат. Соперник выиграл.';
        return {success, text:success ? text : text + ' Попробуй ещё раз.'};
    }

    if (chess.isDraw()) {
        const success = item.goal === 'draw';
        const reason = chess.isStalemate() ? 'пат'
            : chess.isThreefoldRepetition() ? 'троекратное повторение'
            : chess.isDrawByFiftyMoves() ? 'правило 50 ходов'
            : 'недостаточно фигур для мата';
        return {success, text:`Ничья (${reason}). ${success ? 'Цель достигнута.' : 'Попробуй ещё раз.'}`};
    }

    if (item.goal === 'promotion' && lastMove?.color === item.player && lastMove.promotion === 'q') {
        const canCapture = chess.moves({verbose:true}).some(move => move.to === lastMove.to);
        if (!canCapture) return {success:true, text:'Пешка стала ферзём, и соперник не может взять его следующим ходом.'};
    }
    return null;
}

export class StudyPosition {
    constructor(item) {
        this.item = item;
        this.chess = new Chess(item.fen);
        this.step = 0;
        this.lastMove = null;
        this.feedback = '';
        this.wrong = false;
        this.result = null;
    }

    get currentStep() {
        return this.item.steps?.[this.step];
    }

    get userTurn() {
        return !this.result && this.chess.turn() === this.item.player;
    }

    get needsOpponent() {
        return !this.item.steps && !this.result && !this.userTurn;
    }

    playUser(token) {
        if (!this.userTurn) return false;
        let move;
        try {
            move = this.chess.move(token);
        } catch {
            return false;
        }
        const step = this.currentStep;
        if (step && uci(move) !== step.move) {
            this.feedback = step.stalemate && this.chess.isStalemate()
                ? step.stalemate
                : 'Допустимый ход. Попробуй найти ход для текущего задания.';
            this.wrong = true;
            this.chess.undo();
            return false;
        }

        this.lastMove = move;
        this.wrong = false;
        this.feedback = '';
        if (step) {
            this.feedback = step.feedback;
            if (step.reply) this.lastMove = this.chess.move(step.reply);
            this.step++;
            if (!this.currentStep) this.result = {success:true, text:step.feedback};
        } else {
            this.result = resultOfDrill(this.chess, this.item, move);
        }
        return true;
    }

    playOpponent(token) {
        if (!this.needsOpponent) return false;
        try {
            this.lastMove = this.chess.move(token);
        } catch {
            return false;
        }
        this.feedback = `Ход соперника ${russianMove(this.lastMove.san)}. Твой ход.`;
        this.result = resultOfDrill(this.chess, this.item, this.lastMove);
        return true;
    }
}

function loadProgress() {
    try {
        const saved = JSON.parse(localStorage.getItem(storageKey) || '[]');
        if (Array.isArray(saved)) {
            return new Set([...lessons, ...drills].map(item => item.id).filter(id => saved.includes(id)));
        }
    } catch {}
    return new Set();
}

function element(tag, text = '', className = '') {
    const node = document.createElement(tag);
    node.textContent = text;
    node.className = className;
    return node;
}

function action(text, handler) {
    const button = element('button', text);
    button.type = 'button';
    button.addEventListener('click', handler);
    return button;
}

export class Study {
    constructor({host, available, openSchool, say = () => {}}) {
        this.available = available;
        this.say = say;
        this.active = false;
        this.ready = false;
        this.mode = 'lessons';
        this.indices = {lessons:0, drills:0};
        this.completed = loadProgress();
        this.position = new StudyPosition(this.items[this.index]);

        const overview = element('article');
        const tabs = element('div', '', 'practice-tabs');
        this.modes = Object.entries(labels).map(([mode, label]) => {
            const button = action(label, () => {
                if (mode !== this.mode) this.select(mode, this.indices[mode]);
            });
            tabs.append(button);
            return {mode, button};
        });
        const label = element('label');
        this.selectorLabel = element('span', 'Выбери урок');
        this.selector = element('select');
        this.selector.addEventListener('change', () => {
            this.select(this.mode, this.selector.selectedIndex);
            this.selector.selectedIndex = this.index;
        });
        label.append(this.selectorLabel, this.selector);
        this.progress = element('p', '', 'muted');
        overview.append(tabs, label, this.progress);
        overview.append(action('Дебюты и гамбиты →',openSchool));

        const split = element('div', '', 'practice-split');
        const boardPanel = element('article', '', 'practice-board-panel');
        this.side = element('p', '', 'muted board-heading');
        this.task = element('p', '', 'task-card');
        boardPanel.append(this.side, this.task);
        this.board = new PracticeBoard(boardPanel, {onMove:move => this.play(move)});

        const panel = element('article', '', 'practice-panel');
        this.title = element('h2');
        this.intro = element('p');
        this.stepLabel = element('p', '', 'muted');

        this.status = element('p', '', 'practice-status');
        this.status.setAttribute('role','status');
        this.hintText = element('p', '', 'muted');
        this.hintText.setAttribute('aria-live','polite');
        const controls = element('div', '', 'practice-actions');
        this.hintButton = action('Подсказка', () => this.showHint());
        this.resetButton = action('Сначала', () => this.select(this.mode, this.index));
        this.retryButton = action('Повторить ход соперника', () => this.searchMove('reply'));
        this.nextButton = action('Дальше', () => this.select(this.mode, this.index + 1));
        controls.append(this.hintButton, this.resetButton, this.retryButton, this.nextButton);
        panel.append(this.title, this.intro, this.stepLabel, this.status, this.hintText, controls);
        split.append(boardPanel, panel);
        host.append(overview, split);
        this.renderOptions();
        this.render(true);
    }

    get items() {
        return collections[this.mode];
    }

    get index() {
        return this.indices[this.mode];
    }

    allowed() {
        return this.active && this.available();
    }

    setActive(active) {
        if (this.active === active) return;
        this.active = active;
        this.ready = this.allowed();
        if (!active || !this.ready) this.stopSearch();
        this.render(true);
        if (this.ready && this.position.needsOpponent) void this.searchMove('reply');
    }

    refreshAvailability() {
        if (!this.active) return;
        const ready = this.allowed();
        if (ready === this.ready) return;
        this.ready = ready;
        if (!ready) this.stopSearch();
        this.render(true);
        if (ready && this.position.needsOpponent) void this.searchMove('reply');
    }

    stopSearch() {
        this.search = null;
        this.engine?.close();
        this.engine = null;
    }

    select(mode, index) {
        if (!this.allowed() || !collections[mode]?.[index]) return;
        this.stopSearch();
        this.mode = mode;
        this.indices[mode] = index;
        this.position = new StudyPosition(this.items[index]);
        this.hint = null;
        this.issue = '';
        this.renderOptions();
        this.render(true);
        if (this.position.needsOpponent) void this.searchMove('reply');
    }

    play(move) {
        if (!this.allowed() || this.search || !this.position.userTurn) return;
        this.hint = null;
        this.issue = '';
        const first=this.position.playUser(uci(move)) ? move : null;
        this.finishIfComplete();
        this.render(false,first);
        if (this.position.needsOpponent) void this.searchMove('reply');
    }

    finishIfComplete() {
        const {item, result} = this.position;
        if (result) this.stopSearch();
        if (!result?.success || this.completed.has(item.id)) return;
        this.completed.add(item.id);
        try {
            localStorage.setItem(storageKey, JSON.stringify([...this.completed]));
        } catch {
            this.say('Прогресс сохранён только до закрытия приложения.');
        }
        this.renderOptions();
    }

    showHint() {
        if (!this.allowed() || this.search || !this.position.userTurn) return;
        const step = this.position.currentStep;
        if (!step) {
            void this.searchMove('hint');
            return;
        }
        this.hint = {text:step.hint, token:step.move};
        this.render();
    }

    async searchMove(kind) {
        if (!this.allowed() || this.search || this.position.item.steps) return;
        if (kind === 'hint' ? !this.position.userTurn : !this.position.needsOpponent) return;
        const job = {kind};
        this.search = job;
        this.issue = '';
        this.render();
        try {
            if (!this.engine) {
                this.engine = new UciEngine();
                await this.engine.init();
            }
            if (this.search !== job || !this.allowed()) return;
            const {chess, item} = this.position;
            const paths = chess.history({verbose:true}).map(uci);
            const depth = kind === 'hint' ? 16 : 14;
            const [best] = await this.engine.evaluate(item.fen, depth, {paths});
            if (this.search !== job || !this.allowed()) return;
            const move = chess.moves({verbose:true}).find(candidate => uci(candidate) === best?.best);
            if (!move) throw Error('Нет допустимого хода Stockfish');
            if (kind === 'hint') {
                this.hint = {token:best.best, text:`Stockfish предлагает ${russianMove(move.san)}.`};
            } else {
                this.position.playOpponent(best.best);
            }
            this.search = null;
            this.finishIfComplete();
            this.render();
        } catch {
            if (this.search !== job || !this.allowed()) return;
            this.issue = kind === 'hint' ? 'Подсказка недоступна. Попробуй ещё раз.'
                : 'Соперник не ответил. Повтори ход движка или начни заново.';
            this.stopSearch();
            this.render();
        } finally {
            if (this.search === job && !this.allowed()) this.refreshAvailability();
        }
    }

    renderOptions() {
        const lessonMode = this.mode === 'lessons';
        this.selectorLabel.textContent = lessonMode ? 'Выбери урок' : 'Выбери эндшпиль';
        const options = this.items.map(item => element('option', item.title + (this.completed.has(item.id) ? ' ✓' : '')));
        this.selector.replaceChildren(...options);
        this.selector.selectedIndex = this.index;
        this.progress.textContent = `${lessonMode ? 'Пройдено' : 'Выполнено'} ${this.items.filter(item => this.completed.has(item.id)).length} из ${this.items.length}`;
    }

    render(reset = false, leadMove = null) {
        const {item, chess, currentStep, result, userTurn, lastMove, feedback, wrong, step} = this.position;
        const ready = this.allowed();
        this.selector.disabled = !ready;
        for (const {mode, button} of this.modes) {
            button.classList.toggle('active', mode === this.mode);
            button.setAttribute('aria-pressed', String(mode === this.mode));
            button.disabled = !ready;
        }

        this.title.textContent = item.title;
        this.intro.textContent = item.intro;
        this.stepLabel.hidden = !item.steps;
        this.stepLabel.textContent = item.steps ? `Шаг ${Math.min(step + 1, item.steps.length)} из ${item.steps.length}` : '';
        this.task.textContent = currentStep?.task ?? item.task ?? '';
        this.task.hidden = !!result;
        this.side.textContent = item.player === 'w' ? 'Ты играешь белыми' : 'Ты играешь чёрными';
        let status = '', tone = '';
        if (!ready && this.active) [status, tone] = [blockedText,'warn'];
        else if (result) [status, tone] = [result.text,result.success ? 'good' : 'warn'];
        else if (this.search) status = this.search.kind === 'reply' ? 'Соперник думает…' : 'Поиск подсказки…';
        else if (this.issue) [status, tone] = [this.issue,'warn'];
        else if (feedback) [status, tone] = [feedback,wrong ? 'warn' : 'good'];
        this.status.textContent = status;
        this.status.className = 'practice-status' + (tone ? ' ' + tone : '');
        this.hintText.textContent = ready ? this.hint?.text ?? '' : '';
        this.hintText.hidden = !this.hintText.textContent;

        this.hintButton.disabled = !ready || !userTurn || !!this.search;
        this.resetButton.disabled = !ready;
        this.nextButton.hidden = !result?.success || this.index + 1 >= this.items.length;
        this.nextButton.disabled = !ready;
        this.retryButton.hidden = !this.position.needsOpponent || !this.issue;
        this.retryButton.disabled = !ready || !!this.search;
        this.board.render(chess, {move:lastMove, token:ready ? this.hint?.token : null,
            flipped:item.player === 'b', enabled:ready && userTurn && !this.search, reset, leadMove});
    }
}
