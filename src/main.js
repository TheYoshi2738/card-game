import './style.css';
const STORAGE_KEY = 'card-game-state-v1';
const PROGRESS_KEY = 'card-game-progress-v1';
// [Шпион] Настройки режима.
const SPY_KEYWORD = 'ШПИОН';          // Ключевое слово, которое видит шпион
const SPY_MIN_PLAYERS = 3;
const SPY_MAX_PLAYERS = 20;
const SPY_DEFAULT_PLAYERS = 4;
const SPY_REVEAL_LOCK_MS = 500;       // Защита от двойного тапа по кнопке, появившейся на месте нажатой
const SPY_KEY = 'card-game-spy-v1';
const MODE_KEY = 'card-game-mode-v1';
const defaultState = {
  name: 'Колода для друзей',
  categories: [
    { id: 'talk', name: 'Разговоры' },
    { id: 'fun', name: 'Весёлое' },
    { id: 'dreams', name: 'Мечты' }
  ],
  cards: [
    { id: 'c1', categoryId: 'talk', text: 'Какой разговор ты помнишь до сих пор?' },
    { id: 'c2', categoryId: 'talk', text: 'Какое качество ты больше всего ценишь в людях?' },
    { id: 'c3', categoryId: 'fun', text: 'Какая самая нелепая вещь случалась с тобой в путешествии?' },
    { id: 'c4', categoryId: 'fun', text: 'Если бы у тебя было нелепое суперспособность, что бы это было?' },
    { id: 'c5', categoryId: 'dreams', text: 'Чему ты хотел бы научиться в ближайший год?' },
    { id: 'c6', categoryId: 'dreams', text: 'Если бы можно было на год переехать куда угодно, что бы ты выбрал?' }
  ]
};
const $ = (selector) => document.querySelector(selector);
const clone = (value) => JSON.parse(JSON.stringify(value));
let state = loadState();
let selectedCategory = 'all';
let drawPile = [];
let currentCardId = null;
let playedCardIds = new Set();
let editingCardId = null;
let toastTimer;
// [Шпион] Состояние режима.
let mode = 'classic';
let spy = null;                 // инициализируется в конце файла
let spyAdvanceLocked = false;
let spyLockTimer;
const spyActions = { primary: null, secondary: null, extra: null };
function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return clone(defaultState);
    return validateDeck(JSON.parse(raw));
  } catch {
    return clone(defaultState);
  }
}
function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    $('#save-status').textContent = 'Сохранено на этом устройстве';
  } catch {
    $('#save-status').textContent = 'Не удалось сохранить: хранилище недоступно';
    toast('Браузер не разрешил сохранить данные. Проверь настройки приватности.');
  }
}
function saveProgress() {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({
      selectedCategory,
      drawPile,
      currentCardId,
      playedCardIds: [...playedCardIds]
    }));
  } catch {
    $('#game-hint').textContent = 'Не удалось сохранить прогресс в этом браузере.';
  }
}
function restoreProgress() {
  try {
    const saved = JSON.parse(localStorage.getItem(PROGRESS_KEY) || 'null');
    if (!saved || !Array.isArray(saved.drawPile)) return false;
    selectedCategory = saved.selectedCategory === 'all' ||
      state.categories.some(category => category.id === saved.selectedCategory)
      ? saved.selectedCategory : 'all';
    const validIds = new Set(cardsInDeck().map(card => card.id));
    drawPile = saved.drawPile.filter(id => validIds.has(id));
    currentCardId = validIds.has(saved.currentCardId) ? saved.currentCardId : null;
    // Поддержка старого формата прогресса без playedCardIds.
    if (Array.isArray(saved.playedCardIds)) {
      playedCardIds = new Set(saved.playedCardIds.filter(id => validIds.has(id)));
    } else {
      playedCardIds = new Set([...validIds].filter(id => !drawPile.includes(id)));
    }
    if (currentCardId) playedCardIds.add(currentCardId);
    drawPile = drawPile.filter(id => !playedCardIds.has(id));
    // Новые карточки добавляются в текущий раунд.
    const accountedFor = new Set([...drawPile, ...playedCardIds]);
    cardsInDeck().forEach(card => {
      if (!accountedFor.has(card.id)) drawPile.push(card.id);
    });
    saveProgress();
    return true;
  } catch {
    return false;
  }
}
function uid() {
  return globalThis.crypto?.randomUUID?.() ??
    `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
function validateDeck(input) {
  if (!input || !Array.isArray(input.categories) || !Array.isArray(input.cards)) {
    throw new Error('Неверный формат колоды');
  }
  const categories = input.categories
    .map(c => ({
      id: String(c.id || uid()),
      name: String(c.name || '').trim()
    }))
    .filter(c => c.name);
  if (!categories.length) {
    throw new Error('Добавь хотя бы одну категорию');
  }
  const categoryIds = new Set(categories.map(c => c.id));
  // Дедупликация карточек по id.
  // При совпадении id сохраняется первая карточка.
  const seenCardIds = new Set();
  const cards = input.cards.reduce((result, c) => {
    const id = String(c.id || uid());
    const text = String(c.text || '').trim();
    if (!text || seenCardIds.has(id)) return result;
    seenCardIds.add(id);
    result.push({
      id,
      categoryId: categoryIds.has(String(c.categoryId))
        ? String(c.categoryId)
        : categories[0].id,
      text
    });
    return result;
  }, []);
  return {
    name: String(input.name || 'Моя колода'),
    categories,
    cards
  };
}
function shuffle(items) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
// [Шпион] Вспомогательные функции.
function randomItem(items) {
  return items[Math.floor(Math.random() * items.length)];
}
function plural(n, one, few, many) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}
function cardsInDeck() {
  return state.cards.filter(card =>
    selectedCategory === 'all' || card.categoryId === selectedCategory
  );
}
function resetPile(showMessage = false) {
  drawPile = shuffle(cardsInDeck().map(card => card.id));
  currentCardId = null;
  playedCardIds = new Set();
  renderGame();
  saveProgress();
  if (showMessage) toast('Колода перемешана');
}
function drawCard() {
  if (!drawPile.length) return;
  const id = drawPile.pop();
  currentCardId = id;
  playedCardIds.add(id);
  saveProgress();
  const element = $('#playing-card');
  element.classList.add('is-changing');
  window.setTimeout(() => {
    renderGame();
    element.classList.remove('is-changing');
  }, 130);
}
function renderGame() {
  const card = state.cards.find(item => item.id === currentCardId);
  const category = card &&
    state.categories.find(item => item.id === card.categoryId);
  const total = cardsInDeck().length;
  const remaining = drawPile.length;
  $('#card-category').textContent = card
    ? (category?.name || 'КАРТА')
    : 'ГОТОВ К ИГРЕ';
  $('#card-content').innerHTML = '';
  if (card) {
    const text = document.createElement('div');
    text.textContent = card.text;
    $('#card-content').append(text);
  } else {
    const placeholder = document.createElement('div');
    placeholder.className = 'card-placeholder';
    placeholder.innerHTML = 'Нажми на кнопку,<br>чтобы вытянуть карту';
    $('#card-content').append(placeholder);
  }
  $('#card-number').textContent = card
    ? `${total - remaining} / ${total}`
    : '—';
  $('#remaining-label').textContent = `Карт осталось: ${remaining}`;
  $('#total-label').textContent = String(total);
  $('#progress-fill').style.width =
    `${total ? ((total - remaining) / total) * 100 : 0}%`;
  $('#draw-button').disabled = remaining === 0;
  $('#draw-button').innerHTML = remaining === 0
    ? 'Колода закончилась'
    : (card
      ? 'Следующая карта <span aria-hidden="true">↗</span>'
      : 'Вытянуть карту <span aria-hidden="true">↗</span>');
  $('#game-hint').textContent = total === 0
    ? 'Добавь карточки в настройках, чтобы начать игру.'
    : remaining === 0
      ? 'Все карты показаны. Сбрось колоду, чтобы начать новый раунд.'
      : 'Каждая карта выпадет только один раз за раунд.';
}
// =====================================================================
// [Шпион] Состояние, сохранение, логика
// =====================================================================
function createSpyState(players = SPY_DEFAULT_PLAYERS) {
  return { players, usedCardIds: [], phase: 'setup', deal: null };
}
function clampPlayers(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return SPY_DEFAULT_PLAYERS;
  return Math.min(SPY_MAX_PLAYERS, Math.max(SPY_MIN_PLAYERS, n));
}
function normalizeDeal(d) {
  if (!d || typeof d.text !== 'string' || !d.text) return null;
  const players = clampPlayers(d.players);
  const spyIndex = Number(d.spyIndex);
  const playerIndex = Number(d.playerIndex);
  if (!Number.isInteger(spyIndex) || spyIndex < 0 || spyIndex >= players) return null;
  if (!Number.isInteger(playerIndex) || playerIndex < 0 || playerIndex >= players) return null;
  return {
    cardId: String(d.cardId || ''),
    text: d.text,
    categoryName: String(d.categoryName || ''),
    players,
    spyIndex,
    playerIndex,
    viewed: Boolean(d.viewed),
    revealed: false,       // После перезагрузки карта всегда скрыта.
    questionShown: false   // [Шпион] И вопрос тоже.
  };
}
function loadSpy() {
  try {
    const saved = JSON.parse(localStorage.getItem(SPY_KEY) || 'null');
    if (!saved || typeof saved !== 'object') return createSpyState();
    const players = clampPlayers(saved.players);
    const validIds = new Set(state.cards.map(c => c.id));
    const usedCardIds = Array.isArray(saved.usedCardIds)
      ? saved.usedCardIds.filter(id => validIds.has(id))
      : [];
    const deal = normalizeDeal(saved.deal);
    const phase = deal && (saved.phase === 'dealing' || saved.phase === 'round')
      ? saved.phase
      : 'setup';
    return { players, usedCardIds, phase, deal: phase === 'setup' ? null : deal };
  } catch {
    return createSpyState();
  }
}
function saveSpy() {
  try {
    localStorage.setItem(SPY_KEY, JSON.stringify(spy));
  } catch {
    $('#spy-hint').textContent = 'Не удалось сохранить прогресс в этом браузере.';
  }
}
function usedSpyCardCount() {
  const validIds = new Set(state.cards.map(c => c.id));
  return spy.usedCardIds.filter(id => validIds.has(id)).length;
}
// Случайная категория (из тех, где остались карточки) → случайная карточка в ней.
function pickSpyCard() {
  if (!state.cards.length) return null;
  const validIds = new Set(state.cards.map(c => c.id));
  let used = new Set(spy.usedCardIds.filter(id => validIds.has(id)));
  let available = state.cards.filter(c => !used.has(c.id));
  if (!available.length) {
    used = new Set();
    available = [...state.cards];
    toast('Все карточки сыграны — колода перемешана заново');
  }
  const categoryIds = [...new Set(available.map(c => c.categoryId))];
  const categoryId = randomItem(categoryIds);
  const card = randomItem(available.filter(c => c.categoryId === categoryId));
  used.add(card.id);
  spy.usedCardIds = [...used];
  return card;
}
function startSpyDeal() {
  if (!state.cards.length) {
    toast('Сначала добавь карточки в настройках');
    return;
  }
  const card = pickSpyCard();
  if (!card) return;
  const category = state.categories.find(c => c.id === card.categoryId);
  spy.deal = {
    cardId: card.id,
    text: card.text,                 // Снимок: правки колоды не ломают текущую раздачу.
    categoryName: category?.name || 'Без категории',
    players: spy.players,
    spyIndex: Math.floor(Math.random() * spy.players),
    playerIndex: 0,
    viewed: false,
    revealed: false,
    questionShown: false             // [Шпион]
  };
  spy.phase = 'dealing';
  saveSpy();
  renderSpy(true);
}
// [Шпион] Короткая блокировка кнопки, которая появляется на месте только что нажатой.
function lockSpyAdvance() {
  spyAdvanceLocked = true;
  clearTimeout(spyLockTimer);
  spyLockTimer = window.setTimeout(() => {
    spyAdvanceLocked = false;
    renderSpy();
  }, SPY_REVEAL_LOCK_MS);
}
function revealSpyCard() {
  const deal = spy.deal;
  if (spy.phase !== 'dealing' || !deal) return;
  deal.revealed = true;
  deal.viewed = true;
  lockSpyAdvance();
  saveSpy();
  renderSpy(true);
}
function hideSpyCard() {
  if (!spy.deal) return;
  spy.deal.revealed = false;
  saveSpy();
  renderSpy(true);
}
function passSpyCard() {
  const deal = spy.deal;
  if (spy.phase !== 'dealing' || !deal || !deal.viewed || spyAdvanceLocked) return;
  if (deal.playerIndex >= deal.players - 1) return startSpyRound();
  deal.playerIndex += 1;
  deal.viewed = false;
  deal.revealed = false;
  saveSpy();
  renderSpy(true);
}
function startSpyRound() {
  const deal = spy.deal;
  if (!deal || !deal.viewed || spyAdvanceLocked) return;
  deal.revealed = false;
  deal.questionShown = false; // [Шпион] Вопрос скрыт в начале раунда.
  spy.phase = 'round';
  lockSpyAdvance();           // [Шпион] Защита от двойного тапа «Начать раунд» → «Новая раздача».
  saveSpy();
  renderSpy(true);
}
// [Шпион] Показать / скрыть карточку, которую видели все, кроме шпиона.
function toggleSpyQuestion() {
  const deal = spy.deal;
  if (spy.phase !== 'round' || !deal) return;
  deal.questionShown = !deal.questionShown;
  saveSpy();
  renderSpy(true);
}
function cancelSpyDeal() {
  if (!confirm('Отменить раздачу? Эта карточка не вернётся в колоду до сброса.')) return;
  spy.phase = 'setup';
  spy.deal = null;
  saveSpy();
  renderSpy(true);
  toast('Раздача отменена');
}
function goToSpySetup() {
  spy.phase = 'setup';
  spy.deal = null;
  saveSpy();
  renderSpy(true);
}
function changeSpyPlayers(delta) {
  if (spy.phase !== 'setup') return;
  spy.players = clampPlayers(spy.players + delta);
  saveSpy();
  renderSpy();
}
function resetSpyPool() {
  spy.usedCardIds = [];
  saveSpy();
  renderSpy();
  toast('Колода режима перемешана');
}
// Вызывается после изменений колоды в настройках.
function refreshSpyAfterDeckChange() {
  const validIds = new Set(state.cards.map(c => c.id));
  spy.usedCardIds = spy.usedCardIds.filter(id => validIds.has(id));
  saveSpy();
  renderSpy();
}
// [Шпион] Отрисовка.
function applySpyButton(slot, config) {
  const el = $(`#spy-${slot}`);
  spyActions[slot] = config?.action || null;
  el.classList.toggle('hidden', !config);
  if (!config) return;
  el.textContent = config.text;
  if (config.arrow) {
    const arrow = document.createElement('span');
    arrow.setAttribute('aria-hidden', 'true');
    arrow.textContent = '↗';
    el.append(' ', arrow);
  }
  el.disabled = Boolean(config.disabled);
}
function renderSpy(animate = false) {
  const cardEl = $('#spy-card');
  const deal = spy.deal;
  const total = state.cards.length;
  const used = usedSpyCardCount();
  const remaining = total - used;
  const view = {
    face: false, blank: false,
    top: '', main: '', mainClass: 'spy-main', sub: '',
    bottomLeft: '', bottomRight: '',
    label: '', fill: 0, right: '',
    primary: null, secondary: null, extra: null,
    hint: ''
  };
  if (spy.phase === 'dealing' && deal) {
    const k = deal.playerIndex + 1;
    const isLast = k === deal.players;
    const isSpy = deal.playerIndex === deal.spyIndex;
    const advance = isLast
      ? { text: 'Начать раунд', arrow: true, action: startSpyRound }
      : { text: `Передать игроку ${k + 1}`, arrow: true, action: passSpyCard };
    advance.disabled = spyAdvanceLocked;
    view.label = `Игрок ${k} из ${deal.players}`;
    view.fill = ((deal.playerIndex + (deal.viewed ? 1 : 0)) / deal.players) * 100;
    view.right = String(deal.players);
    view.extra = { text: 'Отменить раздачу', action: cancelSpyDeal };
    if (deal.revealed) {
      // Лицевая сторона: текст карточки или ключевое слово.
      view.face = true;
      view.top = deal.categoryName;
      if (isSpy) {
        view.main = SPY_KEYWORD;
        view.mainClass = 'spy-main spy-keyword';
      } else {
        view.main = deal.text;
        view.mainClass = 'spy-text';
      }
      view.bottomLeft = 'КОЛОДА';
      view.bottomRight = `ИГРОК ${k} / ${deal.players}`;
      view.primary = advance;
      view.secondary = { text: 'Скрыть', action: hideSpyCard };
      view.hint = isLast
        ? 'Ты последний. Запомни карту и начинайте раунд.'
        : 'Запомни карту и передай устройство дальше.';
    } else if (deal.playerIndex === 0) {
      // Перед первым игроком: тема открыта всем.
      view.top = 'ТЕМА РАУНДА';
      view.main = deal.categoryName;
      view.sub = 'Покажите тему всем, затем игрок 1 смотрит карту';
      view.primary = deal.viewed
        ? advance
        : { text: 'Показать карту', action: revealSpyCard };
      view.secondary = deal.viewed
        ? { text: 'Показать снова', action: revealSpyCard }
        : null;
      view.hint = deal.viewed
        ? 'Карта скрыта. Можно посмотреть ещё раз или передать дальше.'
        : 'Тема видна всем. Игрок 1, нажми «Показать карту» так, чтобы никто не видел.';
    } else {
      // Пустая рубашка.
      view.blank = true;
      view.primary = deal.viewed
        ? advance
        : { text: 'Показать карту', action: revealSpyCard };
      view.secondary = deal.viewed
        ? { text: 'Показать снова', action: revealSpyCard }
        : null;
      view.hint = deal.viewed
        ? 'Карта скрыта. Можно посмотреть ещё раз или передать дальше.'
        : `Устройство у игрока ${k}. Смотри карту так, чтобы никто не видел.`;
    }
  } else if (spy.phase === 'round' && deal) {
    const playersText = `${deal.players} ${plural(deal.players, 'ИГРОК', 'ИГРОКА', 'ИГРОКОВ')}`;
    view.label = 'Все посмотрели карту';
    view.fill = 100;
    view.right = String(deal.players);
    // [Шпион] «Новая раздача» активна всегда (кроме короткой защиты от двойного тапа).
    view.primary = {
      text: 'Новая раздача',
      arrow: true,
      action: startSpyDeal,
      disabled: total === 0 || spyAdvanceLocked
    };
    view.extra = { text: 'Изменить игроков', action: goToSpySetup };
    if (deal.questionShown) {
      // Лицевая сторона: вопрос, который видели нешпионы.
      view.face = true;
      view.top = deal.categoryName;
      view.main = deal.text;
      view.mainClass = 'spy-text';
      view.bottomLeft = 'ВОПРОС РАУНДА';
      view.bottomRight = playersText;
      view.secondary = { text: 'Скрыть вопрос', action: toggleSpyQuestion };
      view.hint = 'Эту карточку видели все, кроме шпиона.';
    } else {
      view.top = 'РАУНД';
      view.main = 'Раунд идёт';
      view.sub = `Тема: ${deal.categoryName}`;
      view.bottomRight = playersText;
      view.secondary = { text: 'Показать вопрос', action: toggleSpyQuestion };
      view.hint = 'Обсуждайте и ищите шпиона. Когда закончите — покажите вопрос.';
    }
  } else {
    // Настройка перед раздачей.
    view.top = 'НОВАЯ РАЗДАЧА';
    view.main = `${spy.players} ${plural(spy.players, 'игрок', 'игрока', 'игроков')}`;
    view.sub = total ? 'Нажми «Раздать», чтобы начать' : 'В колоде нет карточек';
    view.label = `Карт осталось: ${remaining}`;
    view.fill = total ? (used / total) * 100 : 0;
    view.right = String(total);
    view.primary = { text: 'Раздать', arrow: true, action: startSpyDeal, disabled: total === 0 };
    view.secondary = { text: '↻ Сбросить', action: resetSpyPool, disabled: used === 0 };
    view.hint = total === 0
      ? 'Добавь карточки в настройках, чтобы начать игру.'
      : `Один случайный игрок увидит «${SPY_KEYWORD}» вместо карточки. Карточки не повторяются до сброса.`;
  }
  // Применяем к DOM.
  $('#spy-setup').classList.toggle('hidden', spy.phase !== 'setup');
  $('#spy-players').textContent = String(spy.players);
  $('#spy-minus').disabled = spy.players <= SPY_MIN_PLAYERS;
  $('#spy-plus').disabled = spy.players >= SPY_MAX_PLAYERS;
  cardEl.classList.toggle('is-back', !view.face);
  cardEl.classList.toggle('is-blank', view.blank);
  $('#spy-card-top').textContent = view.top;
  $('#spy-card-spark').classList.toggle('hidden', view.blank);
  // Текст карточки попадает в DOM только когда карта открыта.
  const content = $('#spy-card-content');
  content.replaceChildren();
  if (view.main) {
    const main = document.createElement('div');
    main.className = view.mainClass;
    main.textContent = view.main;
    content.append(main);
  }
  if (view.sub) {
    const sub = document.createElement('div');
    sub.className = 'spy-sub';
    sub.textContent = view.sub;
    content.append(sub);
  }
  $('#spy-card-bottom-left').textContent = view.bottomLeft;
  $('#spy-card-bottom-right').textContent = view.bottomRight;
  $('#spy-player-label').textContent = view.label;
  $('#spy-progress-fill').style.width = `${view.fill}%`;
  $('#spy-right-label').textContent = view.right;
  applySpyButton('primary', view.primary);
  applySpyButton('secondary', view.secondary);
  applySpyButton('extra', view.extra);
  $('#spy-hint').textContent = view.hint;
  if (animate) {
    cardEl.classList.remove('is-flipping');
    void cardEl.offsetWidth; // Перезапуск CSS-анимации.
    cardEl.classList.add('is-flipping');
  }
}
// [Шпион] Переключение режимов.
const MODE_TEXT = {
  classic: {
    title: 'Время поговорить.',
    intro: 'Вытягивайте темы по одной. Повторы появятся только после сброса колоды.'
  },
  spy: {
    title: 'Найди шпиона.',
    intro: 'Передавайте устройство по кругу. Все увидят одну карточку, а шпион — только ключевое слово.'
  }
};
function loadMode() {
  try {
    return localStorage.getItem(MODE_KEY) === 'spy' ? 'spy' : 'classic';
  } catch {
    return 'classic';
  }
}
function setMode(next) {
  mode = next === 'spy' ? 'spy' : 'classic';
  document.querySelectorAll('.mode-tab').forEach(tab => {
    const active = tab.dataset.mode === mode;
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', String(active));
  });
  $('#mode-classic').classList.toggle('hidden', mode !== 'classic');
  $('#mode-spy').classList.toggle('hidden', mode !== 'spy');
  $('#mode-title').textContent = MODE_TEXT[mode].title;
  $('#mode-intro').textContent = MODE_TEXT[mode].intro;
  // При уходе из режима открытая карта скрывается.
  if (mode !== 'spy' && spy?.deal?.revealed) {
    spy.deal.revealed = false;
    saveSpy();
  }
  renderSpy();
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    // Не критично.
  }
}
// =====================================================================
// Редактор
// =====================================================================
function renderCategorySelects() {
  const options = `<option value="all">Все категории</option>` +
    state.categories.map(c =>
      `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`
    ).join('');
  $('#category-select').innerHTML = options;
  $('#category-select').value = selectedCategory;
  $('#card-category-select').innerHTML = state.categories
    .map(c =>
      `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`
    )
    .join('');
}
function renderEditor() {
  renderCategorySelects();
  $('#cards-count').textContent = String(state.cards.length);
  $('#categories-count').textContent = String(state.categories.length);
  $('#cards-list').innerHTML = '';
  state.cards.forEach(card => {
    const category = state.categories.find(c => c.id === card.categoryId);
    const row = document.createElement('div');
    row.className = 'item-row';
    const main = document.createElement('div');
    main.className = 'item-main';
    const title = document.createElement('strong');
    title.textContent = card.text;
    const sub = document.createElement('small');
    sub.textContent = category?.name || 'Без категории';
    main.append(title, sub);
    const actions = document.createElement('div');
    actions.className = 'item-actions';
    actions.append(
      actionButton('Изменить', () => editCard(card.id)),
      actionButton('Удалить', () => deleteCard(card.id), true)
    );
    row.append(main, actions);
    $('#cards-list').append(row);
  });
  $('#categories-list').innerHTML = '';
  state.categories.forEach(category => {
    const count = state.cards.filter(c => c.categoryId === category.id).length;
    const row = document.createElement('div');
    row.className = 'item-row';
    const main = document.createElement('div');
    main.className = 'item-main';
    const title = document.createElement('strong');
    title.textContent = category.name;
    const sub = document.createElement('small');
    // [Правка] Склонение.
    sub.textContent = `${count} ${plural(count, 'карточка', 'карточки', 'карточек')}`;
    main.append(title, sub);
    const actions = document.createElement('div');
    actions.className = 'item-actions';
    if (state.categories.length > 1) {
      actions.append(
        actionButton('Удалить', () => deleteCategory(category.id), true)
      );
    }
    row.append(main, actions);
    $('#categories-list').append(row);
  });
}
function actionButton(label, callback, danger = false) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `mini-button${danger ? ' danger' : ''}`;
  button.textContent = label;
  button.addEventListener('click', callback);
  return button;
}
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]);
}
function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(
    () => el.classList.remove('show'),
    2400
  );
}
function openSettings(tab = 'cards') {
  $('#settings-modal').classList.remove('hidden');
  renderEditor();
  switchTab(tab);
}
function closeSettings() {
  $('#settings-modal').classList.add('hidden');
}
function switchTab(tab) {
  document.querySelectorAll('.tab').forEach(el =>
    el.classList.toggle('active', el.dataset.tab === tab)
  );
  ['cards', 'categories', 'json'].forEach(name =>
    $(`#tab-${name}`).classList.toggle('hidden', name !== tab)
  );
}
function resetCardForm() {
  editingCardId = null;
  $('#card-id').value = '';
  $('#card-text').value = '';
  $('#card-save').textContent = 'Добавить карточку';
  $('#card-cancel').classList.add('hidden');
}
function editCard(id) {
  const card = state.cards.find(c => c.id === id);
  if (!card) return;
  editingCardId = id;
  $('#card-id').value = id;
  $('#card-text').value = card.text;
  $('#card-category-select').value = card.categoryId;
  $('#card-save').textContent = 'Сохранить изменения';
  $('#card-cancel').classList.remove('hidden');
  $('#card-text').focus();
  $('#tab-cards').scrollIntoView({
    block: 'start',
    behavior: 'smooth'
  });
}
function deleteCard(id) {
  if (!confirm('Удалить эту карточку?')) return;
  state.cards = state.cards.filter(c => c.id !== id);
  if (currentCardId === id) currentCardId = null;
  drawPile = drawPile.filter(cardId => cardId !== id);
  playedCardIds.delete(id);
  saveState();
  saveProgress();
  renderEditor();
  renderGame();
  refreshSpyAfterDeckChange(); // [Шпион]
  toast('Карточка удалена');
}
function deleteCategory(id) {
  if (state.categories.length <= 1) return;
  const category = state.categories.find(c => c.id === id);
  if (!category) return;
  const cardIdsToDelete = new Set(
    state.cards
      .filter(card => card.categoryId === id)
      .map(card => card.id)
  );
  if (!confirm(
    `Удалить категорию «${category.name}» и ${cardIdsToDelete.size} связанных с ней карточек?`
  )) return;
  // Удаляем категорию.
  state.categories = state.categories.filter(c => c.id !== id);
  // Удаляем все связанные с ней карточки.
  state.cards = state.cards.filter(card => card.categoryId !== id);
  // Очищаем игровой прогресс от удалённых карточек.
  drawPile = drawPile.filter(cardId => !cardIdsToDelete.has(cardId));
  for (const cardId of cardIdsToDelete) {
    playedCardIds.delete(cardId);
  }
  if (cardIdsToDelete.has(currentCardId)) {
    currentCardId = null;
  }
  // Если удаляется редактируемая карточка, сбрасываем форму.
  if (cardIdsToDelete.has(editingCardId)) {
    resetCardForm();
  }
  if (selectedCategory === id) {
    selectedCategory = 'all';
  }
  resetPile();
  saveState();
  renderEditor();
  refreshSpyAfterDeckChange(); // [Шпион]
  toast('Категория и связанные карточки удалены');
}
function exportDeck() {
  const blob = new Blob(
    [JSON.stringify(state, null, 2)],
    { type: 'application/json' }
  );
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'my-card-deck.json';
  a.click();
  URL.revokeObjectURL(url);
}
async function importDeck(raw) {
  const parsed = validateDeck(JSON.parse(raw));
  state = parsed;
  selectedCategory = 'all';
  resetPile();
  saveState();
  renderEditor();
  // [Шпион] Новая колода — новый пул и сброс раздачи; число игроков сохраняем.
  spy = createSpyState(spy.players);
  saveSpy();
  renderSpy();
  $('#json-input').value = '';
  $('#import-file').value = '';
  toast('Колода успешно импортирована');
}
// Игровые события.
$('#draw-button').addEventListener('click', drawCard);
$('#reset-button').addEventListener('click', () => resetPile(true));
$('#category-select').addEventListener('change', event => {
  selectedCategory = event.target.value;
  resetPile();
});
// [Шпион] События режима.
document.querySelectorAll('.mode-tab').forEach(tab =>
  tab.addEventListener('click', () => setMode(tab.dataset.mode))
);
$('#spy-minus').addEventListener('click', () => changeSpyPlayers(-1));
$('#spy-plus').addEventListener('click', () => changeSpyPlayers(1));
$('#spy-primary').addEventListener('click', () => spyActions.primary?.());
$('#spy-secondary').addEventListener('click', () => spyActions.secondary?.());
$('#spy-extra').addEventListener('click', () => spyActions.extra?.());
// Настройки.
$('#settings-open').addEventListener('click', () => openSettings());
$('#manage-open').addEventListener('click', () => openSettings());
document.querySelectorAll('.close-modal').forEach(button =>
  button.addEventListener('click', closeSettings)
);
$('#settings-modal').addEventListener('click', event => {
  if (event.target === $('#settings-modal')) closeSettings();
});
document.querySelectorAll('.tab').forEach(button =>
  button.addEventListener('click', () => switchTab(button.dataset.tab))
);
// Добавление и редактирование карточек.
$('#card-form').addEventListener('submit', event => {
  event.preventDefault();
  const text = $('#card-text').value.trim();
  const categoryId = $('#card-category-select').value;
  if (!text || !categoryId) return;
  if (editingCardId) {
    const card = state.cards.find(c => c.id === editingCardId);
    if (card) {
      card.text = text;
      card.categoryId = categoryId;
    }
  } else {
    state.cards.push({
      id: uid(),
      categoryId,
      text
    });
  }
  resetPile();
  saveState();
  renderEditor();
  resetCardForm();
  refreshSpyAfterDeckChange(); // [Шпион]
  toast('Карточка сохранена');
});
$('#card-cancel').addEventListener('click', resetCardForm);
// Добавление категорий.
$('#category-form').addEventListener('submit', event => {
  event.preventDefault();
  const name = $('#category-name').value.trim();
  if (!name) return;
  if (state.categories.some(
    c => c.name.toLowerCase() === name.toLowerCase()
  )) {
    return toast('Такая категория уже есть');
  }
  state.categories.push({
    id: uid(),
    name
  });
  $('#category-name').value = '';
  saveState();
  renderEditor();
  toast('Категория добавлена');
});
// Экспорт и импорт JSON.
$('#export-json').addEventListener('click', exportDeck);
$('#copy-json').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(
      JSON.stringify(state, null, 2)
    );
    toast('JSON скопирован');
  } catch {
    $('#json-input').value = JSON.stringify(state, null, 2);
    toast('Скопируй JSON из поля ниже');
  }
});
$('#import-json').addEventListener('click', async () => {
  try {
    await importDeck($('#json-input').value);
  } catch (error) {
    toast(`Не удалось импортировать: ${error.message}`);
  }
});
$('#import-file').addEventListener('change', async event => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    await importDeck(await file.text());
  } catch (error) {
    toast(`Не удалось импортировать: ${error.message}`);
  }
});
// Закрытие настроек клавишей Escape.
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') closeSettings();
});
// Инициализация.
spy = loadSpy(); // [Шпион]
if (restoreProgress()) {
  renderGame();
} else {
  resetPile();
}
saveState();
renderEditor();
saveSpy();           // [Шпион] Сохраняем очищенное состояние.
setMode(loadMode()); // [Шпион] Восстанавливаем режим и рисуем его.
