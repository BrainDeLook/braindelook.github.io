(function () {
    'use strict';

    if (window.plugin_dreamerscast_ready) return;
    window.plugin_dreamerscast_ready = true;

    var BASE = 'https://dreamerscast.com';

    Lampa.Manifest.plugins = {
        type: 'video',
        version: '1.3.1',
        name: 'Dreamerscast',
        description: 'Онлайн просмотр релизов команды Dream Cast',
        component: 'dreamerscast'
    };

    var styles = document.createElement('style');
    styles.textContent = [
        '.dreamerscast .dreamerscast__item { margin: .5em 1.5em; padding: 1em 1.2em; border-radius: .5em; background: rgba(255,255,255,.08); }',
        '.dreamerscast .dreamerscast__item.focus { background: rgba(255,255,255,.22); box-shadow: inset 0 0 0 .15em #fff; }'
    ].join('\n');
    document.head.appendChild(styles);

    if (Lampa.SettingsApi) {
        Lampa.SettingsApi.addComponent({
            component: 'dreamerscast',
            name: 'Dreamerscast',
            icon: '<svg viewBox="0 0 24 24" width="24" height="24"><path fill="currentColor" d="M8 5v14l11-7z"/></svg>'
        });
        Lampa.SettingsApi.addParam({
            component: 'dreamerscast',
            param: {
                name: 'dreamerscast_player',
                type: 'select',
                values: { android: 'Внешний Android (ViMu и другие)', default: 'По настройкам Lampa', lampa: 'Встроенный Lampa' },
                default: 'android'
            },
            field: { name: 'Плеер по умолчанию' }
        });
    }

        function norm(s) {
        return (s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9]+/g, ' ').trim();
    }

    // Чем больше число, тем лучше релиз подходит под карточку Lampa
    function score(rel, names) {
        var best = 0;
        var r = [norm(rel.russian), norm(rel.original)];
        names.forEach(function (n) {
            if (!n) return;
            r.forEach(function (x) {
                if (!x) return;
                if (x === n) best = Math.max(best, 3);
                else if (x.indexOf(n) === 0 || n.indexOf(x) === 0) best = Math.max(best, 2);
                else if (x.indexOf(n) >= 0 || n.indexOf(x) >= 0) best = Math.max(best, 1);
            });
        });
        return best;
    }

    function Component(object) {
        var network = new Lampa.Reguest();
        var scroll = new Lampa.Scroll({ mask: true, over: true });
        var html = $('<div class="dreamerscast"></div>');
        var viewport = scroll.render();
        scroll.minus();
        scroll.append(html[0]);
        var last;
        var movie = object.movie || {};
        var self = this;

        // ---------- поиск ----------
        this.create = function () {
            this.activity.loader(true);

            var queries = [];
            [movie.title, movie.name, movie.original_title, movie.original_name].forEach(function (q) {
                if (q && queries.indexOf(q) < 0) queries.push(q);
            });

            // Название в Lampa часто английское, а на Dreamerscast — ромадзи/русское,
            // поэтому добавляем альтернативные названия из TMDB
            var alt = movie.alternative_titles || {};
            (alt.results || alt.titles || []).forEach(function (t) {
                var n = t && t.title;
                if (n && /[a-zа-яё]/i.test(n) && queries.indexOf(n) < 0) queries.push(n);
            });
            queries = queries.slice(0, 8);

            this.names = queries.map(norm);

            this.search(queries.slice());
            return this.render();
        };

        this.search = function (queries) {
            var q = queries.shift();
            if (!q) return this.empty();

            network.clear();
            network.silent(BASE + '/', function (data) {
                if (typeof data === 'string') {
                    try { data = JSON.parse(data); } catch (e) { data = {}; }
                }
                var list = (data && data.releases) || [];
                list = list.filter(function (r) { return score(r, self.names) > 0; });

                if (list.length) {
                    list.sort(function (a, b) { return score(b, self.names) - score(a, self.names); });
                    self.showReleases(list);
                } else self.search(queries);
            }, function () {
                self.search(queries);
            }, 'search=' + encodeURIComponent(q) + '&status=&pageSize=16&pageNumber=1', {
                dataType: 'json',
                headers: { 'X-Requested-With': 'XMLHttpRequest' }
            });
        };

        // ---------- выбор релиза (сезона) ----------
        this.showReleases = function (list) {
            if (list.length === 1) return this.loadRelease(list[0]);

            this.reset();
            this.activity.loader(false);

            list.forEach(function (rel) {
                var info = [rel.dateissue, rel.season, rel.series + ' из ' + rel.currentSeries + ' эп.'].filter(Boolean).join(' • ');
                self.addItem(rel.russian + (rel.original ? ' / ' + rel.original : ''), info, function () {
                    self.loadRelease(rel);
                });
            });
            this.finish();
        };

        // ---------- страница релиза ----------
        this.loadRelease = function (rel) {
            if (!/^\/home\/release\/[a-z0-9-]+\/?$/i.test(rel.url)) return this.empty();

            this.reset();
            this.activity.loader(true);
            this.release = rel;

            network.clear();
            network.silent(BASE + rel.url, function (str) {
                self.parseRelease(String(str));
            }, function () {
                self.parseRelease('');
            }, false, { dataType: 'text' });
        };

        this.parseRelease = function (str) {
            var episodes = [];
            var m = str.match(/atob\(\s*["']([^"']+)["']\s*\)\s*\.split\(\s*["']\|\|\|\|["']\s*\)/);
            if (m && /^[a-z0-9+/]+={0,2}$/i.test(m[1]) && m[1].length % 4 === 0) {
                atob(m[1]).split('||||').forEach(function (url, index) {
                    url = url.trim();
                    if (/^https:\/\/play\.dreamerscast\.com\/hls\/[^\s?#]+\.m3u8(?:\?[^\s#]*)?$/i.test(url)) {
                        episodes.push({ number: index + 1, url: url });
                    }
                });
            }

            if (!episodes.length) return this.empty('Dreamerscast не вернул видео для этого релиза');

            this.activity.loader(false);
            var rel = this.release;
            var multi = episodes.length > 1 || episodes[0].number > 1;
            var queue = episodes.map(function (episode) {
                return {
                    title: multi ? 'Серия ' + episode.number : (rel.russian || rel.original || 'Смотреть'),
                    url: episode.url
                };
            });

            this.reset();
            queue.forEach(function (ep, i) {
                self.addItem(ep.title, multi ? rel.russian : '', function () {
                    self.playEpisode(queue, i);
                }, function () {
                    Lampa.Select.show({
                        title: 'Открыть серию в плеере',
                        items: [
                            { title: 'Внешний Android (ViMu и другие)', player: 'android' },
                            { title: 'Встроенный Lampa', player: 'lampa' }
                        ],
                        onBack: function () { self.start(); },
                        onSelect: function (item) {
                            self.start();
                            self.playEpisode(queue, i, item.player);
                        }
                    });
                });
            });
            this.finish();
        };

        this.playEpisode = function (queue, index, player) {
            if (Lampa.Activity.active().activity !== this.activity) return;
            var episode = queue[index];
            var launch = player || Lampa.Storage.field('dreamerscast_player') || 'android';
            if (launch === 'android' && !Lampa.Platform.is('android')) {
                return Lampa.Noty.show('Для запуска ViMu открой lampa.mx в приложении Lampa для Android.');
            }
            if (launch !== 'default') Lampa.Player.runas(launch);
            Lampa.Player.play({ title: episode.title, url: episode.url, playlist: queue, isonline: true });
            Lampa.Player.playlist(queue);
        };

            // ---------- UI ----------
        this.reset = function () {
            last = null;
            html.empty();
            scroll.reset();
        };

        this.addItem = function (title, subtitle, onEnter, onLong) {
            var el = $('<div class="selector dreamerscast__item">' +
                '<div style="font-size:1.3em"></div><div style="opacity:.6;margin-top:.3em"></div></div>');
            el.children().eq(0).text(title);
            el.children().eq(1).text(subtitle || '');
            el.on('hover:enter', onEnter);
            if (onLong) el.on('hover:long', onLong);
            el.on('hover:focus', function () {
                last = el[0];
                scroll.update(el, true);
            });
            html.append(el);
        };

        this.finish = function () {
            this.start();
        };

        this.empty = function (message) {
            this.activity.loader(false);
            this.reset();
            html.append($('<div class="empty" style="padding:2em;text-align:center"></div>').text(
                message || 'Не удалось найти «' + (movie.title || movie.name || '') + '» на Dreamerscast'
            ));
            this.finish();
        };

        // ---------- жизненный цикл компонента ----------
        this.start = function () {
            if (Lampa.Activity.active().activity !== this.activity) return;

            Lampa.Controller.add('content', {
                toggle: function () {
                    Lampa.Layer.update(viewport);
                    Lampa.Controller.collectionSet(viewport);
                    Lampa.Controller.collectionFocus(last || false, viewport);
                },
                left: function () {
                    if (Navigator.canmove('left')) Navigator.move('left');
                    else Lampa.Controller.toggle('menu');
                },
                right: function () { Navigator.move('right'); },
                up: function () {
                    if (Navigator.canmove('up')) Navigator.move('up');
                    else Lampa.Controller.toggle('head');
                },
                down: function () {
                    if (Navigator.canmove('down')) Navigator.move('down');
                },
                back: function () { Lampa.Activity.backward(); }
            });
            Lampa.Controller.toggle('content');
        };

        this.render = function () { return viewport; };
        this.pause = function () {};
        this.stop = function () {};
        this.destroy = function () {
            network.clear();
            scroll.destroy();
            html.remove();

        };
    }

    Lampa.Component.add('dreamerscast', Component);

    // ---------- кнопка в карточке ----------
    function addButton(e) {
        var root = e.object.activity.render();
        if (root.find('.view--dreamerscast').length) return;

        var btn = $('<div class="full-start__button selector view--dreamerscast">' +
            '<svg viewBox="0 0 24 24" width="24" height="24"><path fill="currentColor" d="M8 5v14l11-7z"/></svg>' +
            '<span>Dreamerscast</span></div>');

        btn.on('hover:enter', function () {
            Lampa.Activity.push({
                url: '',
                title: 'Dreamerscast',
                component: 'dreamerscast',
                movie: e.data.movie,
                page: 1
            });
        });

        var box = root.find('.full-start-new__buttons, .full-start__buttons').eq(0);
        if (!box.length) box = root.find('.view--torrent').parent();
        if (box.length) box.append(btn);
    }

    Lampa.Listener.follow('full', function (e) {
        if (e.type == 'complite') addButton(e);
    });
})();
