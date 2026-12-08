/* ============================================================
   CineOscar - logica compartilhada pelas paginas Oscar e NYT.
   Cada pagina chama CineApp.init({...}) com seus dados/tema.
   ============================================================ */
(function () {
  'use strict';

  var config = null;
  var watchedIds = [];
  var currentMovie = null;
  var autoSaveTimer = null;

  var CREDENTIAL_KEYS = {
    user: 'cineoscar_gh_user',
    repo: 'cineoscar_gh_repo',
    token: 'cineoscar_gh_token'
  };

  var LEGACY_CREDENTIAL_KEYS = {
    user: ['oscar_gh_user', 'gh_user', 'nyt_gh_user'],
    repo: ['oscar_gh_repo', 'gh_repo', 'nyt_gh_repo'],
    token: ['oscar_gh_token', 'gh_token', 'nyt_gh_token']
  };

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function normalizeText(value) {
    return String(value == null ? '' : value)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function findMovieBySlug(slug) {
    var base = normalizeText(String(slug).replace(/-\d{4}$/, ''));
    if (!base) return null;
    var i;
    for (i = 0; i < config.data.length; i++) {
      var movie = config.data[i];
      if (normalizeText(movie.title) === base) return movie;
      if (movie.originalTitle && normalizeText(movie.originalTitle) === base) return movie;
    }
    for (i = 0; i < config.data.length; i++) {
      var fallback = normalizeText(config.data[i].title);
      if (fallback && base.indexOf(fallback) === 0) return config.data[i];
    }
    return null;
  }

  /**
   * Aceita os formatos antigos e novos:
   *   [92, 45]  |  ["parasite-2020"]  |  { watchedIds: [...] }
   * Slugs antigos sao convertidos para o id numerico do filme.
   */
  function normalizeWatched(raw) {
    var list = [];
    if (Array.isArray(raw)) list = raw;
    else if (raw && Array.isArray(raw.watchedIds)) list = raw.watchedIds;
    else if (raw && Array.isArray(raw.ids)) list = raw.ids;

    var seen = {};
    var ids = [];
    list.forEach(function (item) {
      var id = null;
      if (typeof item === 'number' && isFinite(item)) {
        id = item;
      } else if (typeof item === 'string') {
        var trimmed = item.trim();
        if (/^\d+$/.test(trimmed)) {
          id = parseInt(trimmed, 10);
        } else {
          var movie = findMovieBySlug(trimmed);
          if (movie) id = movie.id;
        }
      }
      if (id !== null && !seen[id] && config.data.some(function (m) { return m.id === id; })) {
        seen[id] = true;
        ids.push(id);
      }
    });
    return ids;
  }

  function loadWatched() {
    try {
      var raw = JSON.parse(localStorage.getItem(config.storageKey));
      return normalizeWatched(raw);
    } catch (err) {
      return [];
    }
  }

  function persistWatched() {
    localStorage.setItem(config.storageKey, JSON.stringify(watchedIds));
  }

  function isWatched(id) {
    return watchedIds.indexOf(id) !== -1;
  }

  function init(userConfig) {
    if (!userConfig || !Array.isArray(userConfig.data)) {
      console.error('CineApp.init: informe um array de filmes em "data".');
      return;
    }
    config = userConfig;
    config.total = config.data.length;
    config.posterDir = config.posterDir || 'posters';
    config.githubFile = config.githubFile || 'meus_assistidos.json';
    config.githubMessage = config.githubMessage || 'Atualiza progresso';
    config.drawBadge = config.drawBadge || 'year';
    config.gridBadge = config.gridBadge || 'rank';
    config.emoji = config.emoji || '🎬';
    config.filterMode = config.filterMode || 'decade';

    watchedIds = loadWatched();
    persistWatched();

    var search = $('search-input');
    if (search) search.addEventListener('input', renderCatalog);

    updatePoolCount();
    drawMovie();
    renderWatched();
    renderCatalog();
    loadGitHubConfig();
  }

  /* ---------- Abas e filtros ---------- */

  function switchTab(button, tabName) {
    if (typeof button === 'string') {
      tabName = button;
      button = null;
    }
    document.querySelectorAll('.tab-btn').forEach(function (btn) {
      btn.classList.remove('active');
    });
    document.querySelectorAll('.tab-content').forEach(function (content) {
      content.classList.remove('active');
    });
    if (!button) button = document.querySelector('.tab-btn[data-tab="' + tabName + '"]');
    if (button) button.classList.add('active');
    var target = $('tab-' + tabName);
    if (target) target.classList.add('active');
  }

  function toggleDecade(chip) {
    chip.classList.toggle('active');
    updatePoolCount();
  }

  function selectAllDecades(status) {
    document.querySelectorAll('#decade-chips .chip').forEach(function (chip) {
      if (status) chip.classList.add('active');
      else chip.classList.remove('active');
    });
    updatePoolCount();
  }

  function selectDrawStatus(chip) {
    var group = $('draw-status-chips');
    if (!group) return;
    group.querySelectorAll('.chip').forEach(function (item) {
      item.classList.remove('active');
    });
    chip.classList.add('active');
    updatePoolCount();
  }

  function genreMatches(genre, selected) {
    if (!genre) return false;
    var wanted = normalizeText(selected);
    return String(genre).split('/').some(function (part) {
      return normalizeText(part) === wanted;
    });
  }

  function getFilteredPool() {
    var activeFilters = Array.prototype.map.call(
      document.querySelectorAll('#decade-chips .chip.active'),
      function (chip) {
        return config.filterMode === 'category'
          ? (chip.dataset.category || '')
          : parseInt(chip.dataset.decade, 10);
      }
    );
    var genreEl = $('genre-select');
    var selectedGenre = genreEl ? genreEl.value : 'ALL';
    var drawStatusChip = document.querySelector('#draw-status-chips .chip.active');
    var drawStatus = drawStatusChip ? drawStatusChip.dataset.status : 'ALL';

    return config.data.filter(function (movie) {
      if (isWatched(movie.id)) return false;
      if (drawStatus === 'WINNERS' && movie.winner === false) return false;
      if (config.filterMode === 'category') {
        var movieCategories = movie.categories || [movie.category];
        var matchesCategory = activeFilters.some(function (category) {
          return movieCategories.indexOf(category) !== -1;
        });
        if (!matchesCategory) return false;
      } else {
        var decade = Math.floor(movie.year / 10) * 10;
        if (activeFilters.indexOf(decade) === -1) return false;
      }
      if (selectedGenre !== 'ALL' && !genreMatches(movie.genre, selectedGenre)) return false;
      return true;
    });
  }

  function updatePoolCount() {
    var counter = $('pool-counter');
    if (!counter) return;
    var pool = getFilteredPool();
    counter.innerText = 'Pool do Sorteio: ' + pool.length + ' filmes disponíveis';
  }

  /* ---------- Sorteio ---------- */

  function badgeText(movie, kind) {
    var badge = kind === 'draw' ? config.drawBadge : config.gridBadge;
    if (typeof badge === 'function') return badge(movie);
    if (badge === 'rank') return '#' + movie.id;
    if (badge === 'category') return movie.categoryShort || movie.category || '';
    if (badge === 'none') return '';
    return String(movie.year);
  }

  function trailerUrl(movie) {
    if (movie.trailer) return movie.trailer;
    var query = (movie.originalTitle || movie.title) + ' ' + movie.year + ' trailer';
    return 'https://www.youtube.com/results?search_query=' + encodeURIComponent(query);
  }

  function imdbId(movie) {
    var match = String(movie.imdb || '').match(/tt\d+/);
    return match ? match[0] : '';
  }

  function stremioUrl(movie) {
    var id = imdbId(movie);
    return id ? 'stremio:///detail/movie/' + id + '/' + id : '';
  }

  function originalTitle(movie) {
    return movie.originalTitle || movie.title;
  }

  function translatedTitle(movie) {
    var original = originalTitle(movie);
    if (movie.titlePt && movie.titlePt !== original) return movie.titlePt;
    if (movie.title !== original) return movie.title;
    return '';
  }

  function displayTitle(movie) {
    return originalTitle(movie);
  }

  function categoryDisplay(category) {
    return category === 'Estrangeiro' ? 'Filme Estrangeiro' : category;
  }

  function extraCategories(movie) {
    var categories = movie.categories || [movie.category];
    return categories.filter(function (category) { return category !== movie.category; });
  }

  function drawMovie() {
    var pool = getFilteredPool();
    var titleEl = $('draw-title');
    var metaEl = $('draw-meta');
    var synopsisEl = $('draw-synopsis');
    var imdbEl = $('draw-imdb');
    var badgeEl = $('draw-badge');
    var posterImg = $('draw-poster');
    var fallbackTitle = $('fallback-title');
    var trailerEl = $('draw-trailer');
    var stremioEl = $('draw-stremio');
    var altTitleEl = $('draw-alt-title');
    var winnerEl = $('draw-winner');
    var fallbackEmojiEl = $('fallback-emoji');

    if (!pool.length) {
      currentMovie = null;
      titleEl.innerText = 'Nenhum filme encontrado';
      metaEl.innerText = 'Ajuste os filtros de década, gênero ou vencedores.';
      synopsisEl.innerText = 'Você já assistiu todos os filmes deste filtro ou não há opções marcadas.';
      imdbEl.href = '#';
      imdbEl.style.display = 'none';
      if (trailerEl) trailerEl.style.display = 'none';
      if (stremioEl) stremioEl.style.display = 'none';
      if (altTitleEl) altTitleEl.style.display = 'none';
      if (winnerEl) winnerEl.style.display = 'none';
      if (fallbackEmojiEl) fallbackEmojiEl.innerText = config.emoji;
      posterImg.style.display = 'none';
      fallbackTitle.innerText = '—';
      badgeEl.innerText = '—';
      return;
    }

    currentMovie = pool[Math.floor(Math.random() * pool.length)];

    var display = displayTitle(currentMovie);
    var translated = translatedTitle(currentMovie);
    var extras = extraCategories(currentMovie);
    var metaParts = [String(currentMovie.year)];
    if (currentMovie.director) metaParts.push(currentMovie.director);
    if (currentMovie.genre) metaParts.push(currentMovie.genre);
    if (currentMovie.winner === false) metaParts.push('Indicado ao Oscar');
    if (extras.length) {
      metaParts.push('Também: ' + extras.map(categoryDisplay).join(' · '));
    }

    badgeEl.innerText = badgeText(currentMovie, 'draw');
    titleEl.innerText = display;
    if (winnerEl) winnerEl.style.display = currentMovie.winner === true ? 'flex' : 'none';
    if (fallbackEmojiEl) fallbackEmojiEl.innerText = currentMovie.winner === false ? '🎬' : config.emoji;
    if (altTitleEl) {
      altTitleEl.innerText = translated;
      altTitleEl.style.display = translated ? 'block' : 'none';
    }
    metaEl.innerText = metaParts.join(' • ');
    synopsisEl.innerText = currentMovie.synopsis;
    imdbEl.href = currentMovie.imdb;
    imdbEl.style.display = 'inline-flex';
    if (trailerEl) {
      trailerEl.href = trailerUrl(currentMovie);
      trailerEl.style.display = 'inline-flex';
    }
    if (stremioEl) {
      var stremio = stremioUrl(currentMovie);
      stremioEl.href = stremio || '#';
      stremioEl.style.display = stremio ? 'inline-flex' : 'none';
    }
    fallbackTitle.innerText = display;

    posterImg.alt = 'Pôster de ' + display;
    posterImg.onload = function () { posterImg.style.display = 'block'; };
    posterImg.onerror = function () { posterImg.style.display = 'none'; };
    posterImg.style.display = 'block';
    posterImg.src = config.posterDir + '/' + currentMovie.id + '.jpg';
  }

  function markAsWatchedCurrent() {
    if (!currentMovie) return;
    setWatched(currentMovie.id, true);
    drawMovie();
  }

  /* ---------- Assistidos ---------- */

  function setWatched(id, watched) {
    var has = isWatched(id);
    if (watched && !has) watchedIds.push(id);
    if (!watched && has) watchedIds = watchedIds.filter(function (wId) { return wId !== id; });
    persistWatched();
    renderWatched();
    renderCatalog();
    updatePoolCount();
    if (config.autoSave) scheduleAutoSave();
  }

  function toggleWatched(id) {
    setWatched(id, !isWatched(id));
  }

  function removeFromWatched(id) {
    setWatched(id, false);
  }

  function cardHtml(movie, watched) {
    var badgeValue = badgeText(movie, 'grid');
    var badge = badgeValue
      ? '<div class="rank-badge">' + escapeHtml(badgeValue) + '</div>'
      : '';
    var winnerBadge = movie.winner === true
      ? '<div class="winner-badge" role="img" title="Vencedor do Oscar de Melhor Filme" aria-label="Vencedor do Oscar de Melhor Filme">🏆</div>'
      : '';
    var fallbackEmoji = movie.winner === false ? '🎬' : config.emoji;
    var display = displayTitle(movie);
    var posterImg = '<img class="grid-poster" loading="lazy" alt="Pôster de ' + escapeHtml(display) + '"' +
      ' src="' + config.posterDir + '/' + movie.id + '.jpg"' +
      ' onerror="this.style.display=\'none\'">';
    var translated = translatedTitle(movie);
    var altTitle = translated
      ? '<div class="grid-alt-title">' + escapeHtml(translated) + '</div>'
      : '';
    var extras = extraCategories(movie);
    var extraLine = extras.length
      ? '<div class="grid-categories">Também: ' + extras.map(categoryDisplay).map(escapeHtml).join(' · ') + '</div>'
      : '';
    var stremio = stremioUrl(movie);
    var stremioLink = stremio
      ? '<a href="' + escapeHtml(stremio) + '" class="grid-stremio" title="Abrir no app Stremio">Stremio</a>'
      : '';
    var metaParts = [String(movie.year)];
    if (movie.director) metaParts.push(escapeHtml(movie.director));
    if (movie.winner === false) metaParts.push('Indicado');
    var meta = metaParts.join(' • ');
    var action = watched
      ? '<button class="action-btn btn-skip" style="padding:6px; font-size:0.75rem;" onclick="toggleWatched(' + movie.id + ')">✔ Assistido</button>'
      : '<button class="action-btn btn-draw" style="padding:6px; font-size:0.75rem;" onclick="toggleWatched(' + movie.id + ')">+ Marcar</button>';

    return '<div class="grid-card"' + (watched ? ' style="opacity:0.55;"' : '') + '>' +
      '<div class="grid-poster-container">' + badge + winnerBadge +
        '<div class="grid-fallback" aria-hidden="true"><span>' + fallbackEmoji + '</span><strong>' + escapeHtml(display) + '</strong></div>' +
        posterImg +
        '<div class="poster-synopsis" aria-hidden="true">' +
          '<strong>Sinopse</strong>' +
          '<p>' + escapeHtml(movie.synopsis) + '</p>' +
        '</div>' +
      '</div>' +
      '<div class="grid-info">' +
        '<div>' +
          '<div class="grid-title">' + escapeHtml(display) + '</div>' +
          altTitle +
          '<div class="grid-meta">' + meta + '</div>' +
          extraLine +
          '<div class="grid-links">' +
            '<a href="' + escapeHtml(movie.imdb) + '" target="_blank" rel="noopener" class="grid-imdb">IMDb</a>' +
            '<a href="' + escapeHtml(trailerUrl(movie)) + '" target="_blank" rel="noopener" class="grid-trailer">Trailer</a>' +
            stremioLink +
          '</div>' +
        '</div>' + action +
      '</div>' +
    '</div>';
  }

  function renderWatched() {
    var countEl = $('count-watched-tab');
    if (countEl) countEl.innerText = watchedIds.length;

    var watchedWinners = config.data.filter(function (m) {
      return isWatched(m.id) && m.winner !== false;
    }).length;
    var progressTotal = config.progressTotal || config.total;
    var pct = Math.min(100, Math.round((watchedWinners / progressTotal) * 100));
    $('progress-percentage').innerText = pct + '%';
    $('progress-fill').style.width = pct + '%';

    var grid = $('watched-grid');
    if (!grid) return;
    grid.innerHTML = '';

    var watchedMovies = config.data.filter(function (m) { return isWatched(m.id); });
    if (!watchedMovies.length) {
      grid.innerHTML = '<div class="empty-state">Nenhum filme marcado como assistido ainda.</div>';
      return;
    }
    grid.innerHTML = watchedMovies.map(function (m) { return cardHtml(m, true); }).join('');
  }

  function selectCatalogCategory(chip) {
    var group = $('catalog-category-chips');
    if (!group) return;
    group.querySelectorAll('.chip').forEach(function (item) {
      item.classList.remove('active');
    });
    chip.classList.add('active');
    renderCatalog();
  }

  function selectCatalogStatus(chip) {
    var group = $('catalog-status-chips');
    if (!group) return;
    group.querySelectorAll('.chip').forEach(function (item) {
      item.classList.remove('active');
    });
    chip.classList.add('active');
    renderCatalog();
  }

  function selectCatalogDecade(chip) {
    var group = $('catalog-decade-chips');
    if (!group) return;
    group.querySelectorAll('.chip').forEach(function (item) {
      item.classList.remove('active');
    });
    chip.classList.add('active');
    renderCatalog();
  }

  function renderCatalog() {
    var searchEl = $('search-input');
    var grid = $('catalog-grid');
    if (!grid) return;

    var search = normalizeText(searchEl ? searchEl.value : '');
    var catalogChip = document.querySelector('#catalog-category-chips .chip.active');
    var catalogCategory = catalogChip ? catalogChip.dataset.category : 'ALL';
    var catalogDecadeChip = document.querySelector('#catalog-decade-chips .chip.active');
    var catalogDecade = catalogDecadeChip ? catalogDecadeChip.dataset.decade : 'ALL';
    var catalogStatusChip = document.querySelector('#catalog-status-chips .chip.active');
    var catalogStatus = catalogStatusChip ? catalogStatusChip.dataset.status : 'ALL';

    var filtered = config.data.filter(function (m) {
      if (catalogStatus === 'WINNERS' && m.winner === false) return false;
      if (catalogCategory && catalogCategory !== 'ALL') {
        var categories = m.categories || [m.category];
        if (categories.indexOf(catalogCategory) === -1) return false;
      }
      if (catalogDecade && catalogDecade !== 'ALL') {
        if (Math.floor(m.year / 10) * 10 !== parseInt(catalogDecade, 10)) return false;
      }
      if (!search) return true;
      return normalizeText(m.title).indexOf(search) !== -1 ||
        normalizeText(m.titlePt || '').indexOf(search) !== -1 ||
        normalizeText(m.originalTitle || '').indexOf(search) !== -1 ||
        normalizeText(m.director).indexOf(search) !== -1 ||
        String(m.year).indexOf(search) !== -1;
    });

    grid.innerHTML = '';
    if (!filtered.length) {
      grid.innerHTML = '<div class="empty-state">Nenhum filme encontrado para esta busca.</div>';
      return;
    }
    grid.innerHTML = filtered.map(function (m) { return cardHtml(m, isWatched(m.id)); }).join('');
  }

  /* ---------- GitHub ---------- */

  function readStored(key, legacyKeys) {
    var value = localStorage.getItem(key);
    if (value) return value;
    for (var i = 0; i < legacyKeys.length; i++) {
      value = localStorage.getItem(legacyKeys[i]);
      if (value) {
        localStorage.setItem(key, value);
        return value;
      }
    }
    return '';
  }

  function getCredentials() {
    return {
      user: readStored(CREDENTIAL_KEYS.user, LEGACY_CREDENTIAL_KEYS.user),
      repo: readStored(CREDENTIAL_KEYS.repo, LEGACY_CREDENTIAL_KEYS.repo),
      token: readStored(CREDENTIAL_KEYS.token, LEGACY_CREDENTIAL_KEYS.token)
    };
  }

  function setStatus(message, kind) {
    var el = $('sync-status');
    if (!el) return;
    el.innerText = message || '';
    el.className = 'sync-status' + (kind === 'error' ? ' error' : '');
  }

  function loadGitHubConfig() {
    var credentials = getCredentials();
    if ($('cfg-user')) $('cfg-user').value = credentials.user;
    if ($('cfg-repo')) $('cfg-repo').value = credentials.repo;
    if ($('cfg-token')) $('cfg-token').value = credentials.token;
  }

  function saveGitHubConfig() {
    var user = $('cfg-user').value.trim();
    var repo = $('cfg-repo').value.trim();
    var token = $('cfg-token').value.trim();

    if (!user || !repo || !token) {
      setStatus('Preencha usuário, repositório e token.', 'error');
      return;
    }

    localStorage.setItem(CREDENTIAL_KEYS.user, user);
    localStorage.setItem(CREDENTIAL_KEYS.repo, repo);
    localStorage.setItem(CREDENTIAL_KEYS.token, token);
    LEGACY_CREDENTIAL_KEYS.user.concat(LEGACY_CREDENTIAL_KEYS.repo, LEGACY_CREDENTIAL_KEYS.token)
      .forEach(function (key) { localStorage.removeItem(key); });
    setStatus('✔ Credenciais salvas neste navegador');
  }

  function clearGitHubConfig() {
    [CREDENTIAL_KEYS.user, CREDENTIAL_KEYS.repo, CREDENTIAL_KEYS.token]
      .concat(LEGACY_CREDENTIAL_KEYS.user, LEGACY_CREDENTIAL_KEYS.repo, LEGACY_CREDENTIAL_KEYS.token)
      .forEach(function (key) { localStorage.removeItem(key); });

    ['cfg-user', 'cfg-repo', 'cfg-token'].forEach(function (id) {
      var input = $(id);
      if (input) input.value = '';
    });
    setStatus('Credenciais removidas deste navegador');
  }

  function b64encode(text) {
    var bytes = new TextEncoder().encode(text);
    var binary = '';
    bytes.forEach(function (byte) { binary += String.fromCharCode(byte); });
    return btoa(binary);
  }

  function b64decode(text) {
    var binary = atob(String(text).replace(/\s/g, ''));
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function repoUrl(credentials) {
    return 'https://api.github.com/repos/' +
      encodeURIComponent(credentials.user) + '/' +
      encodeURIComponent(credentials.repo) + '/contents/' +
      encodeURIComponent(config.githubFile);
  }

  function apiHeaders(credentials) {
    return {
      Authorization: 'Bearer ' + credentials.token,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
  }

  async function responseError(response) {
    try {
      var data = await response.json();
      if (data && data.message) return data.message;
    } catch (err) { /* corpo nao era JSON */ }
    return 'HTTP ' + response.status;
  }

  async function getRemoteSha(url, headers) {
    var response = await fetch(url, { headers: headers, cache: 'no-store' });
    if (response.status === 404) return '';
    if (!response.ok) throw new Error(await responseError(response));
    var data = await response.json();
    return data.sha || '';
  }

  async function syncWithGitHub(mode) {
    var credentials = getCredentials();
    if (!credentials.user || !credentials.repo || !credentials.token) {
      setStatus('Configure usuário, repositório e token primeiro.', 'error');
      return;
    }

    var url = repoUrl(credentials);
    var headers = apiHeaders(credentials);
    setStatus(mode === 'push' ? 'Enviando progresso...' : 'Baixando progresso...');

    try {
      if (mode === 'push') {
        var payload = JSON.stringify({ watchedIds: watchedIds, updated: new Date().toISOString() }, null, 2);
        var body = {
          message: config.githubMessage,
          content: b64encode(payload)
        };
        var sha = await getRemoteSha(url, headers);
        if (sha) body.sha = sha;

        var put = function () {
          return fetch(url, {
            method: 'PUT',
            headers: Object.assign({ 'Content-Type': 'application/json' }, headers),
            body: JSON.stringify(body),
            cache: 'no-store'
          });
        };

        var response = await put();
        if (response.status === 409 || response.status === 422) {
          body.sha = await getRemoteSha(url, headers);
          response = await put();
        }
        if (!response.ok) throw new Error(await responseError(response));
        setStatus('✔ Progresso salvo no GitHub');
        return;
      }

      var getResponse = await fetch(url, { headers: headers, cache: 'no-store' });
      if (getResponse.status === 404) {
        setStatus('Nenhum progresso salvo no GitHub ainda.');
        return;
      }
      if (!getResponse.ok) throw new Error(await responseError(getResponse));

      var file = await getResponse.json();
      var decoded = JSON.parse(b64decode(file.content));
      watchedIds = normalizeWatched(decoded);
      persistWatched();
      renderWatched();
      renderCatalog();
      updatePoolCount();
      setStatus('✔ Progresso baixado do GitHub');
    } catch (err) {
      setStatus('Erro: ' + err.message, 'error');
    }
  }

  function scheduleAutoSave() {
    var credentials = getCredentials();
    if (!credentials.user || !credentials.repo || !credentials.token) return;
    clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(function () {
      syncWithGitHub('push');
    }, 1200);
  }

  /* ---------- Exposicao para os handlers inline ---------- */

  window.CineApp = { init: init };
  window.switchTab = switchTab;
  window.toggleDecade = toggleDecade;
  window.selectAllDecades = selectAllDecades;
  window.selectDrawStatus = selectDrawStatus;
  window.drawMovie = drawMovie;
  window.markAsWatchedCurrent = markAsWatchedCurrent;
  window.toggleWatched = toggleWatched;
  window.removeFromWatched = removeFromWatched;
  window.renderCatalog = renderCatalog;
  window.selectCatalogCategory = selectCatalogCategory;
  window.selectCatalogDecade = selectCatalogDecade;
  window.selectCatalogStatus = selectCatalogStatus;
  window.updatePoolCount = updatePoolCount;
  window.saveGitHubConfig = saveGitHubConfig;
  window.clearGitHubConfig = clearGitHubConfig;
  window.syncWithGitHub = syncWithGitHub;
})();
