import { expect, test } from '@playwright/test';

const setRootFontSize = (page, size = '32px') => page.evaluate(value => {
  document.documentElement.style.fontSize = value;
}, size);

async function expectNoHorizontalOverflow(page) {
  const metrics = await page.evaluate(() => {
    const app = document.querySelector('.app');
    return {
      docScroll: document.documentElement.scrollWidth,
      docClient: document.documentElement.clientWidth,
      appScroll: app ? app.scrollWidth : 0,
      appClient: app ? app.clientWidth : 0,
    };
  });
  expect(metrics.docScroll).toBeLessThanOrEqual(metrics.docClient);
  expect(metrics.appScroll).toBeLessThanOrEqual(metrics.appClient);
}

test.describe('app smoke', () => {
  test('home, player, queue, search, and album work without console errors', async ({ page }) => {
    const errors = [];
    page.on('pageerror', error => errors.push(`pageerror: ${error.message}`));
    page.on('console', message => {
      if (message.type() === 'error') errors.push(`console: ${message.text()}`);
    });

    await page.goto('/');
    // 日间成功为“日间”；否则目录有新节目时为“今日更新”，跨日后为“最新更新”
    await expect(page.getByRole('heading', { name: /日间|今日更新|最新更新/ }).first()).toBeVisible();

    await page.locator('.primary-button').first().click();
    const queueTrigger = page.getByRole('button', { name: '打开播放列表' });
    await expect(queueTrigger).toBeVisible();

    await queueTrigger.click();
    const dialog = page.getByRole('dialog', { name: '播放列表' });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    await page.goto('/search');
    await expect(page.getByRole('heading', { name: '全部专辑' })).toBeVisible();
    await expect(page.getByRole('searchbox', { name: '搜索专辑' })).toBeVisible();

    await page.goto('/album/5');
    await expect(page.getByRole('heading', { name: '节目列表' })).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('route, queue, and player animations collapse under reduced motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const seconds = value => {
      const match = String(value).match(/^([\d.e+-]+)(ms|s)?$/);
      if (!match) return Number.POSITIVE_INFINITY;
      const amount = Number(match[1]);
      return match[2] === 'ms' ? amount / 1000 : amount;
    };

    await page.goto('/search');
    await expect(page.getByRole('heading', { name: '全部专辑' })).toBeVisible();
    const routeDuration = await page.evaluate(() => getComputedStyle(document.querySelector('.route-view')).animationDuration);
    expect(seconds(routeDuration)).toBeLessThanOrEqual(0.001);

    await page.goto('/');
    await expect(page.getByRole('heading', { name: /日间|今日更新|最新更新/ }).first()).toBeVisible();
    await page.getByRole('heading', { name: '日间' }).waitFor({ timeout: 8000 }).catch(() => {});
    const homePlay = page.locator('.primary-button').first();
    const homePlayPath = await homePlay.locator('path').getAttribute('d');
    await homePlay.click();
    await expect(homePlay).toContainText('暂停');
    const homePausePath = await homePlay.locator('path').getAttribute('d');
    expect(homePausePath).not.toBe(homePlayPath);
    await page.waitForTimeout(50);
    expect(await homePlay.locator('path').getAttribute('d')).toBe(homePausePath);

    const miniToggle = page.locator('.mini-toggle');
    await expect(miniToggle).toBeVisible();
    const playerDuration = await page.evaluate(() => getComputedStyle(document.querySelector('.mini-player')).animationDuration);
    expect(seconds(playerDuration)).toBeLessThanOrEqual(0.001);
    const miniPausePath = await miniToggle.locator('path').getAttribute('d');
    await miniToggle.click();
    await expect(miniToggle).toHaveAttribute('aria-label', '播放');
    const miniPlayPath = await miniToggle.locator('path').getAttribute('d');
    expect(miniPlayPath).not.toBe(miniPausePath);
    await page.waitForTimeout(50);
    expect(await miniToggle.locator('path').getAttribute('d')).toBe(miniPlayPath);

    await page.goto('/search');
    await expect(page.getByRole('heading', { name: '全部专辑' })).toBeVisible();
    const favorite = page.locator('.album-results.is-grid .album-action button').first();
    const unfavoritedPath = await favorite.locator('path').getAttribute('d');
    await favorite.click();
    await expect(favorite).toHaveAttribute('aria-pressed', 'true');
    const favoritedPath = await favorite.locator('path').getAttribute('d');
    expect(favoritedPath).not.toBe(unfavoritedPath);
    await page.waitForTimeout(50);
    expect(await favorite.locator('path').getAttribute('d')).toBe(favoritedPath);

    await page.getByRole('button', { name: '打开播放列表' }).click();
    await expect(page.getByRole('dialog', { name: '播放列表' })).toBeVisible();
    const queueDuration = await page.evaluate(() => getComputedStyle(document.querySelector('.queue-sheet')).animationDuration);
    expect(seconds(queueDuration)).toBeLessThanOrEqual(0.001);
  });

  test('album grid covers align at the top of each row', async ({ page }) => {
    await page.goto('/search');
    await expect(page.getByRole('heading', { name: '全部专辑' })).toBeVisible();
    const grid = page.locator('.album-results.is-grid').first();
    const columns = await grid.evaluate(element => getComputedStyle(element).gridTemplateColumns.split(' ').length);
    const tops = await grid.locator('.album-row').evaluateAll((elements, count) => elements.slice(0, count).map(element => Math.round(element.querySelector('.album-art').getBoundingClientRect().top)), columns);
    expect(new Set(tops).size).toBe(1);
  });

  test('grid card action sits below the artwork beside the title', async ({ page }) => {
    await page.goto('/search');
    await expect(page.getByRole('heading', { name: '全部专辑' })).toBeVisible();
    const first = page.locator('.album-results.is-grid .album-row').first();
    const artBottom = await first.locator('.album-art').evaluate(element => element.getBoundingClientRect().bottom);
    const actionTop = await first.locator('.album-action').evaluate(element => element.getBoundingClientRect().top);
    expect(actionTop).toBeGreaterThanOrEqual(artBottom - 1);

    const star = page.locator('.album-results.is-grid .album-action button').first();
    await star.click();
    await expect(star).toHaveAttribute('aria-pressed', 'true');
  });

  test('mobile album favorite actions meet the minimum touch target', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 760 });
    await page.goto('/albums');
    const star = page.locator('.album-results.is-grid .album-action button').first();
    await expect(star).toBeVisible();

    const box = await star.boundingBox();
    expect(Math.round(box.width)).toBeGreaterThanOrEqual(44);
    expect(Math.round(box.height)).toBeGreaterThanOrEqual(44);
  });

  test('mobile dark-mode favorite controls stay visible and focusable', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.setViewportSize({ width: 320, height: 760 });
    await page.goto('/albums');
    const star = page.locator('.album-results.is-grid .album-action button').first();
    await expect(star).toBeVisible();
    await star.focus();
    await expect(star).toBeFocused();

    const box = await star.boundingBox();
    expect(Math.round(box.width)).toBeGreaterThanOrEqual(44);
    expect(Math.round(box.height)).toBeGreaterThanOrEqual(44);
    await expect(star.locator('svg')).toBeVisible();
  });

  test('mobile album content clears the fixed player', async ({ page }) => {
    await page.setViewportSize({ width: 380, height: 844 });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /日间|今日更新|最新更新/ }).first()).toBeVisible();
    await page.locator('.primary-button').first().click();
    await expect(page.locator('.mini-player')).toBeVisible();

    await page.goto('/albums');
    await expect(page.getByRole('heading', { name: '全部专辑' })).toBeVisible();
    const more = page.locator('#category-more');
    await more.scrollIntoViewIfNeeded();
    await more.click();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(50);

    const metrics = await page.evaluate(() => {
      const app = document.querySelector('.app');
      const player = document.querySelector('.mini-player')?.getBoundingClientRect();
      const rows = [...document.querySelectorAll('#category-more + .album-results.is-grid .album-row')];
      const lastRow = rows.at(-1)?.getBoundingClientRect();
      return {
        measuredPlayerHeight: Number.parseFloat(getComputedStyle(app).getPropertyValue('--mini-player-height')),
        actualPlayerHeight: player?.height,
        clearance: player && lastRow ? player.top - lastRow.bottom : null,
      };
    });

    expect(metrics.measuredPlayerHeight).toBeGreaterThan(0);
    expect(Math.abs(metrics.measuredPlayerHeight - metrics.actualPlayerHeight)).toBeLessThanOrEqual(1);
    expect(metrics.clearance).toBeGreaterThanOrEqual(8);
  });

  test('mobile mini player hides on scroll down and returns on scroll up', async ({ page }) => {
    await page.setViewportSize({ width: 380, height: 844 });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /日间|今日更新|最新更新/ }).first()).toBeVisible();
    await page.locator('.primary-button').first().click();
    const player = page.locator('.mini-player');
    await expect(player).toBeVisible();
    const expandedHeight = (await player.boundingBox()).height;
    expect(Math.abs((await player.boundingBox()).y + expandedHeight - (844 - 12))).toBeLessThanOrEqual(1);

    await page.goto('/albums');
    await expect(page.getByRole('heading', { name: '全部专辑' })).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 600));
    await expect(player).toHaveClass(/is-hidden/);
    await expect(player).toBeHidden();
    await expect(player).toHaveAttribute('inert', /.*/);
    await page.waitForTimeout(300);
    const hiddenBox = await player.boundingBox();
    expect(hiddenBox.y).toBeGreaterThanOrEqual(844);

    await page.evaluate(() => window.scrollTo(0, 400));
    await expect(player).not.toHaveClass(/is-hidden/);
    await expect(player).toBeVisible();
    await expect(page.locator('.mini-progress-row input')).toBeVisible();
    await expect(page.getByRole('button', { name: '打开播放列表' })).toBeVisible();
    await page.waitForTimeout(300);
    const restored = await player.boundingBox();
    expect(restored.height).toBeCloseTo(expandedHeight, 0);
    expect(Math.abs(restored.y + restored.height - (844 - 12))).toBeLessThanOrEqual(1);
  });

  test('changes an inline radio preview into a live program and a playable replay', async ({ page }) => {
    const now = Date.parse('2026-12-26T19:59:30+08:00');
    await page.clock.install({ time: now });
    await page.setViewportSize({ width: 320, height: 760 });
    const program = { audioId: 801, audioName: '年终特别节目', albumPic: '/icon-192.png', audioPic: '/icon-180.png',
      liveStartTime: now + 30000, liveDuration: 60000, liveAddress: '/live.aac', aacPlayUrl192: '/preview.aac' };
    const recording = { audioId: 802, audioName: '正常节目', duration: 120000, aacPlayUrl192: '/ordinary.aac' };
    let phase = 0;
    await page.route('**/v3/radio/list**', route => route.fulfill({ json: {
      serverTime: now + phase * 60000,
      result: [recording, { ...program, liveAddress: 'https://cdn.example/live.aac',
        ...(phase === 2 && { isReplay: 1, aacPlayUrl192: '/replay.aac' }) }],
    } }));
    await page.goto('/');
    const row = page.locator('[data-episode-id="801"]');
    await expect(row).toContainText('今天 20:00 开播');
    await expect(row.locator('img')).toHaveAttribute('src', '/icon-180.png');
    await expectNoHorizontalOverflow(page);
    const downloaded = page.waitForEvent('download');
    await row.getByRole('button', { name: /提醒我/ }).click();
    const file = await downloaded;
    expect(file.suggestedFilename()).toMatch(/[.]ics$/);
    const bytes = [];
    for await (const chunk of await file.createReadStream()) bytes.push(chunk);
    expect(Buffer.concat(bytes).toString()).toContain('DTSTART:20261226T120000Z');
    await expect(page.locator('audio')).not.toHaveAttribute('src', /preview|live/);
    phase = 1;
    await page.clock.fastForward(61000);
    await expect(row).toContainText('LIVE');
    await expect(row.getByRole('button')).toBeEnabled();
    await expect(row.locator('img')).toHaveAttribute('src', '/icon-180.png');
    phase = 2;
    await page.clock.fastForward(61000);
    await expect(row).toContainText('回放');
    await row.getByText('回放').click();
    await expect(page.locator('audio')).toHaveAttribute('src', '/replay.aac');
  });

  test('exports a local annual report as a PNG on a narrow screen', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 760 });
    await page.addInitScript(() => {
      const date = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
      localStorage.setItem('nio_listening_v1_' + date, JSON.stringify({
        episodes: { 12: { title: '回顾这一年的新车与生活'.repeat(5), album: '汽车电台', host: '小李', ms: 3720000 } },
        periods: { 早晨: 3720000 },
      }));
    });
    await page.goto('/favorites');
    await page.getByText('收听统计与年度报告').click();
    await expect(page.getByText('累计 1 小时 2 分钟')).toBeVisible();
    await expectNoHorizontalOverflow(page);
    const downloaded = page.waitForEvent('download');
    await page.getByRole('button', { name: '保存年度报告图片' }).click();
    const file = await downloaded;
    expect(file.suggestedFilename()).toMatch(/^NIO-Radio-[0-9]{4}[.]png$/);
    const bytes = [];
    for await (const chunk of await file.createReadStream()) bytes.push(chunk);
    const png = Buffer.concat(bytes);
    expect(png.toString('ascii', 1, 4)).toBe('PNG');
    expect(png.readUInt32BE(16)).toBe(1080);
    expect(png.readUInt32BE(20)).toBe(1380);
  });

  test('desktop favorites page renders', async ({ page }) => {
    await page.goto('/favorites');
    await expect(page.getByRole('heading', { name: '专辑收藏' })).toBeVisible();
  });

  test('legacy hash deep links migrate to the path URL', async ({ page }) => {
    await page.goto('/#/search');
    await expect(page.getByRole('heading', { name: '全部专辑' })).toBeVisible();
    await expect(page).toHaveURL(/\/search$/);
  });

  test('search field shows a focus ring and keeps focus after clearing', async ({ page }) => {
    await page.goto('/search');
    const input = page.getByRole('searchbox', { name: '搜索专辑' });
    await expect(input).toBeVisible();
    await input.focus();
    await expect(input).toBeFocused();

    const outline = await page.locator('.search-field-wrap').evaluate(element => {
      const style = getComputedStyle(element);
      return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
    });
    expect(outline.style).not.toBe('none');
    expect(outline.width).toBeGreaterThanOrEqual(2);

    await input.fill('NIO');
    const clear = page.getByRole('button', { name: '清空搜索' });
    await expect(clear).toBeVisible();
    await clear.click();

    await expect(input).toHaveValue('');
    await expect(input).toBeFocused();
  });
});

test.describe('accessibility and 200% reflow', () => {
  test('320x760 at 200% text zoom reflows home, albums, album error, search, and queue', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 760 });

    await page.goto('/');
    await expect(page.getByRole('heading', { name: /日间|今日更新|最新更新/ }).first()).toBeVisible();
    await setRootFontSize(page);
    await page.locator('.primary-button').first().click();
    await expect(page.locator('.mini-player')).toBeVisible();
    await page.waitForTimeout(350);
    await expectNoHorizontalOverflow(page);

    const home = await page.evaluate(() => {
      const rect = selector => {
        const element = document.querySelector(selector);
        const box = element.getBoundingClientRect();
        return { left: box.left, right: box.right, width: box.width, height: box.height, scrollWidth: element.scrollWidth, clientWidth: element.clientWidth };
      };
      return {
        recommendationCopy: rect('.recommendation-copy'),
        recommendationHeading: rect('.recommendation-copy h1'),
        player: rect('.mini-player'),
        miniCopy: rect('.mini-copy'),
        episodeCopy: rect('.episode-copy'),
      };
    });
    expect(home.recommendationCopy.width).toBeGreaterThanOrEqual(150);
    expect(home.recommendationHeading.width).toBeGreaterThanOrEqual(150);
    expect(home.player.left).toBeGreaterThanOrEqual(0);
    expect(home.player.right).toBeLessThanOrEqual(320);
    expect(home.player.height).toBeLessThan(320);
    expect(home.player.scrollWidth).toBeLessThanOrEqual(home.player.clientWidth + 1);
    expect(home.miniCopy.width).toBeGreaterThanOrEqual(120);
    expect(home.episodeCopy.width).toBeGreaterThanOrEqual(120);

    await page.goto('/albums');
    await setRootFontSize(page);
    await expect(page.getByRole('heading', { name: '全部专辑' })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    const albums = await page.evaluate(() => {
      const rect = selector => {
        const element = document.querySelector(selector);
        const box = element.getBoundingClientRect();
        return { width: box.width, height: box.height, scrollWidth: element.scrollWidth, clientWidth: element.clientWidth };
      };
      return {
        topBar: rect('.top-bar'),
        topTitle: rect('.top-title'),
        categoryLabel: rect('.category-heading .category-label'),
        albumCopy: rect('.album-results.is-grid .album-result-copy'),
      };
    });
    expect(albums.topBar.height).toBeLessThanOrEqual(80);
    expect(albums.topTitle.width).toBeGreaterThanOrEqual(100);
    expect(albums.topTitle.scrollWidth).toBeLessThanOrEqual(albums.topTitle.clientWidth + 1);
    expect(albums.categoryLabel.width).toBeGreaterThanOrEqual(100);
    expect(albums.albumCopy.width).toBeGreaterThanOrEqual(150);

    await page.route('**/gateway-front-external.nio.com/**', route => route.abort());
    await page.goto('/album/5');
    await setRootFontSize(page);
    await expect(page.locator('.inline-error')).toBeVisible();
    await expectNoHorizontalOverflow(page);
    const albumError = await page.evaluate(() => {
      const rect = selector => {
        const element = document.querySelector(selector);
        const box = element.getBoundingClientRect();
        return { left: box.left, right: box.right, width: box.width, height: box.height, scrollWidth: element.scrollWidth, clientWidth: element.clientWidth };
      };
      return {
        error: rect('.inline-error'),
        message: rect('.inline-error span'),
        button: rect('.inline-error button'),
        hero: rect('.album-hero-art'),
        introCopy: rect('.album-intro > div'),
        introHeading: rect('.album-intro h2'),
      };
    });
    expect(albumError.error.right).toBeLessThanOrEqual(320);
    expect(albumError.message.width).toBeGreaterThanOrEqual(150);
    expect(albumError.message.scrollWidth).toBeLessThanOrEqual(albumError.message.clientWidth + 1);
    expect(albumError.button.right).toBeLessThanOrEqual(320);
    expect(albumError.button.height).toBeGreaterThanOrEqual(44);
    expect(albumError.hero.width).toBeLessThanOrEqual(120);
    expect(albumError.introCopy.width).toBeGreaterThanOrEqual(120);
    expect(albumError.introHeading.width).toBeGreaterThanOrEqual(80);
    await page.unroute('**/gateway-front-external.nio.com/**');

    await page.goto('/search');
    await setRootFontSize(page);
    await expect(page.getByRole('heading', { name: '全部专辑' })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    const search = await page.evaluate(() => {
      const rect = selector => {
        const element = document.querySelector(selector);
        const box = element.getBoundingClientRect();
        return { width: box.width, height: box.height, scrollWidth: element.scrollWidth, clientWidth: element.clientWidth };
      };
      return {
        topBar: rect('.top-bar'),
        field: rect('.search-field-wrap'),
        input: rect('.search-field-wrap input'),
        albumCopy: rect('.album-results.is-grid .album-result-copy'),
      };
    });
    expect(search.topBar.height).toBeLessThanOrEqual(80);
    expect(search.field.width).toBeGreaterThanOrEqual(150);
    expect(search.input.width).toBeGreaterThanOrEqual(100);
    expect(search.input.scrollWidth).toBeLessThanOrEqual(search.input.clientWidth + 1);
    expect(search.albumCopy.width).toBeGreaterThanOrEqual(150);

    await page.goto('/');
    await setRootFontSize(page);
    await expect(page.getByRole('heading', { name: /日间|今日更新|最新更新/ }).first()).toBeVisible();
    await page.locator('.primary-button').first().click();
    await page.locator('.queue-control').click();
    await expect(page.getByRole('dialog', { name: '播放列表' })).toBeVisible();
    await page.waitForTimeout(350);
    await expectNoHorizontalOverflow(page);
    const queue = await page.evaluate(() => {
      const sheet = document.querySelector('.queue-sheet');
      const heading = document.querySelector('.sheet-header h2');
      const headingStyle = getComputedStyle(heading);
      const tabs = [...document.querySelectorAll('.queue-tabs button')].map(button => {
        const style = getComputedStyle(button);
        return {
          text: button.textContent.trim(),
          whiteSpace: style.whiteSpace,
          textOverflow: style.textOverflow,
          scrollWidth: button.scrollWidth,
          clientWidth: button.clientWidth,
        };
      });
      return {
        sheetScrollWidth: sheet.scrollWidth,
        sheetClientWidth: sheet.clientWidth,
        headingWidth: heading.getBoundingClientRect().width,
        headingFontSize: parseFloat(headingStyle.fontSize),
        tabs,
      };
    });
    expect(queue.sheetScrollWidth).toBeLessThanOrEqual(queue.sheetClientWidth + 1);
    expect(queue.headingWidth).toBeGreaterThanOrEqual(queue.headingFontSize * 2);
    expect(queue.tabs).toHaveLength(3);
    for (const tab of queue.tabs) {
      expect(tab.whiteSpace).toBe('normal');
      expect(tab.textOverflow).not.toBe('ellipsis');
      expect(tab.scrollWidth).toBeLessThanOrEqual(tab.clientWidth + 1);
    }
  });

  test('320x760 at 200% text zoom keeps the sticky catalog notice readable below the top bar', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 760 });
    const response = await page.request.get('/data/albums.json');
    const payload = await response.json();
    const cached = { ...payload, generatedAt: Date.now() - 10 * 60 * 1000 };
    await page.route('**/data/albums.json', route => route.abort());
    await page.addInitScript(value => {
      window.localStorage.setItem('nio_catalog_cache_v1', JSON.stringify(value));
    }, cached);

    await page.goto('/');
    await setRootFontSize(page);
    const notice = page.locator('.notice-bar');
    await expect(notice).toBeVisible();
    await expect(notice).toContainText('显示的是上次缓存的目录');

    await page.evaluate(() => window.scrollTo(0, 600));
    await page.waitForTimeout(150);
    await expectNoHorizontalOverflow(page);
    const metrics = await page.evaluate(() => {
      const rect = selector => {
        const element = document.querySelector(selector);
        const box = element.getBoundingClientRect();
        return { top: box.top, bottom: box.bottom, left: box.left, right: box.right, width: box.width, height: box.height, scrollWidth: element.scrollWidth, clientWidth: element.clientWidth };
      };
      const message = document.querySelector('.notice-bar-message');
      return {
        topBar: rect('.top-bar'),
        notice: rect('.notice-bar'),
        message: rect('.notice-bar-message'),
        messageFontSize: parseFloat(getComputedStyle(message).fontSize),
        title: rect('.top-title'),
      };
    });
    expect(metrics.topBar.height).toBeLessThanOrEqual(80);
    expect(metrics.notice.top).toBeGreaterThanOrEqual(metrics.topBar.bottom - 1);
    expect(metrics.notice.top).toBeGreaterThanOrEqual(0);
    expect(metrics.notice.bottom).toBeLessThanOrEqual(760);
    expect(metrics.notice.right).toBeLessThanOrEqual(320);
    expect(metrics.message.width).toBeGreaterThanOrEqual(metrics.messageFontSize * 3);
    expect(metrics.message.scrollWidth).toBeLessThanOrEqual(metrics.message.clientWidth + 1);
    expect(metrics.title.scrollWidth).toBeLessThanOrEqual(metrics.title.clientWidth + 1);
  });

  test('queue backdrop click keeps Shift+Tab inside the sheet and background chrome inert on desktop', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /日间|今日更新|最新更新/ }).first()).toBeVisible();
    await page.locator('.primary-button').first().click();
    await expect(page.locator('.mini-player')).toBeVisible();
    await page.getByRole('button', { name: '打开播放列表' }).click();
    const dialog = page.getByRole('dialog', { name: '播放列表' });
    await expect(dialog).toBeVisible();
    await expect(page.locator('.queue-backdrop')).toHaveAttribute('tabindex', '-1');

    const inert = await page.evaluate(() => ({
      nav: document.querySelector('.desktop-nav')?.inert === true,
      player: document.querySelector('.mini-player')?.inert === true,
      content: document.querySelector('.app-content')?.inert === true,
    }));
    expect(inert).toEqual({ nav: true, player: true, content: true });

    await page.locator('.queue-backdrop').click({ position: { x: 10, y: 10 } });
    await page.keyboard.press('Shift+Tab');
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest('.queue-sheet')))).toBe(true);

    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: '打开播放列表' })).toBeFocused();
    const inertAfterClose = await page.evaluate(() => ({
      nav: document.querySelector('.desktop-nav')?.inert === true,
      player: document.querySelector('.mini-player')?.inert === true,
    }));
    expect(inertAfterClose).toEqual({ nav: false, player: false });
  });

  test('desktop progress slider has a 24px hit area, visible focus ring, bubble, and aria-valuetext', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /日间|今日更新|最新更新/ }).first()).toBeVisible();
    await page.locator('.primary-button').first().click();
    await expect(page.locator('.mini-player')).toBeVisible();
    await page.waitForTimeout(350);

    const slider = page.locator('.mini-progress-row input');
    await expect(slider).toBeVisible();
    await expect(slider).toHaveAttribute('aria-valuetext', /^\d+:\d{2} \/ \d+:\d{2}$/);
    const box = await slider.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(24);

    await page.mouse.click(box.x + box.width * 0.25, box.y + 2);
    const topEdgeValue = await slider.evaluate(element => Number(element.value));
    expect(topEdgeValue).toBeGreaterThan(0);
    await page.mouse.click(box.x + box.width * 0.75, box.y + box.height - 2);
    const bottomEdgeValue = await slider.evaluate(element => Number(element.value));
    expect(bottomEdgeValue).toBeGreaterThan(topEdgeValue);

    await page.locator('.queue-control').focus();
    await page.keyboard.press('Shift+Tab');
    await expect(slider).toBeFocused();
    const focus = await slider.evaluate(element => {
      const style = getComputedStyle(element);
      return { outlineStyle: style.outlineStyle, outlineWidth: parseFloat(style.outlineWidth), outlineOffset: parseFloat(style.outlineOffset) };
    });
    expect(focus.outlineStyle).not.toBe('none');
    expect(focus.outlineWidth).toBeGreaterThanOrEqual(2);

    const bubble = page.locator('.mini-progress-bubble');
    await expect(bubble).toBeVisible();
    const valueText = await slider.getAttribute('aria-valuetext');
    expect(valueText).toMatch(/^\d+:\d{2} \/ \d+:\d{2}$/);
    await expect(bubble).toHaveText(valueText);

    const beforeArrow = Number(await slider.inputValue());
    await page.keyboard.press('ArrowRight');
    await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThanOrEqual(beforeArrow + 1);
    const updatedValueText = await slider.getAttribute('aria-valuetext');
    expect(updatedValueText).not.toBe(valueText);
    await expect(bubble).toHaveText(updatedValueText);

    await page.keyboard.press('Tab');
    await expect(bubble).toHaveCount(0);

    const playerBox = await page.locator('.mini-player').boundingBox();
    await page.mouse.move(playerBox.x + 1, box.y + box.height / 2);
    await expect(bubble).toBeVisible();
    const leftBubble = await bubble.boundingBox();
    expect(leftBubble.x).toBeGreaterThanOrEqual(playerBox.x - 1);
    await page.mouse.move(playerBox.x + playerBox.width - 1, box.y + box.height / 2);
    await expect(bubble).toBeVisible();
    const rightBubble = await bubble.boundingBox();
    expect(rightBubble.x + rightBubble.width).toBeLessThanOrEqual(playerBox.x + playerBox.width + 1);

    const bubbleContrast = () => bubble.evaluate(element => {
      const parse = value => value.match(/\d+(?:\.\d+)?/g).slice(0, 3).map(Number);
      const luminance = rgb => {
        const [r, g, b] = rgb.map(value => {
          const channel = value / 255;
          return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const style = getComputedStyle(element);
      const foreground = luminance(parse(style.color));
      const background = luminance(parse(style.backgroundColor));
      return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
    });
    expect(await bubbleContrast()).toBeGreaterThanOrEqual(4.5);
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(bubble).toBeVisible();
    expect(await bubbleContrast()).toBeGreaterThanOrEqual(4.5);
  });

  test('desktop navigation stays on one line at 200% text zoom', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await setRootFontSize(page);
    await expect(page.getByRole('heading', { name: /日间|今日更新|最新更新/ }).first()).toBeVisible();
    await expectNoHorizontalOverflow(page);
    const nav = await page.evaluate(() => {
      const rect = element => {
        const box = element.getBoundingClientRect();
        return { height: box.height, scrollWidth: element.scrollWidth, clientWidth: element.clientWidth };
      };
      const element = document.querySelector('.desktop-nav');
      return {
        nav: rect(element),
        brand: { ...rect(document.querySelector('.desktop-nav-brand')), whiteSpace: getComputedStyle(document.querySelector('.desktop-nav-brand')).whiteSpace },
        links: [...document.querySelectorAll('.desktop-nav-link')].map(link => ({ ...rect(link), whiteSpace: getComputedStyle(link).whiteSpace })),
      };
    });
    expect(nav.nav.scrollWidth).toBeLessThanOrEqual(nav.nav.clientWidth);
    expect(nav.brand.whiteSpace).toBe('nowrap');
    expect(nav.brand.scrollWidth).toBeLessThanOrEqual(nav.brand.clientWidth + 1);
    expect(nav.brand.height).toBeLessThan(80);
    expect(nav.links).toHaveLength(4);
    for (const link of nav.links) {
      expect(link.whiteSpace).toBe('nowrap');
      expect(link.scrollWidth).toBeLessThanOrEqual(link.clientWidth + 1);
      expect(link.height).toBeLessThanOrEqual(80);
    }
  });
});
