import './style.css';

const STORAGE_KEY = 'card-game-state-v1';
const PROGRESS_KEY = 'card-game-progress-v1';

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
    sub.textContent = `${count} карточек`;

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

if (restoreProgress()) {
  renderGame();
} else {
  resetPile();
}

saveState();
renderEditor();