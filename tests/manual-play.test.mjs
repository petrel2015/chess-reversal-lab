import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
const bundle = await build({entryPoints:['tests/game-entry.tsx'], bundle:true, format:'iife', platform:'browser', jsx:'automatic', write:false, define:{'process.env.NODE_ENV':'"production"','process.env.NEXT_PUBLIC_BASE_PATH':'""'}});
const tick = () => new Promise(r => setTimeout(r, 25));
async function app(t, search='', { mobile = false } = {}) {
 const dom = new JSDOM('<div id="root"></div>', {url:'https://chess.test/'+search,runScripts:'dangerously',pretendToBeVisual:true});
 t.after(()=>dom.window.close());
 const w=dom.window; w.localStorage.setItem('locale','zh'); w.MessageChannel=undefined;
 if (mobile) {
   w.innerWidth = 390;
   w.innerHeight = 844;
   w.matchMedia = media => ({
     media, matches: media.includes('max-width: 759px'),
     addEventListener() {}, removeEventListener() {},
   });
   w.scrollTo = () => {};
   w.HTMLElement.prototype.scrollIntoView = () => {};
 }
 const commands=[]; let worker; let copied='';
 w.Worker=class { constructor(){worker={emit:data=>this.emit(data)};} postMessage(cmd){commands.push(cmd); if(cmd==='uci')setTimeout(()=>this.emit('uciok'),0); if(cmd==='isready')setTimeout(()=>this.emit('readyok'),0);} emit(data){this.onmessage?.({data});} terminate(){} };
 Object.defineProperty(w.navigator,'clipboard',{value:{writeText:async text=>{copied=text;}}});
 w.eval(bundle.outputFiles[0].text);
 for(let i=0;i<100 && !w.document.querySelector('main[data-engine="ready"]');i++)await tick();
 const d=w.document;
 const click=async selector=>{const el=d.querySelector(selector);assert.ok(el,selector);el.click();await tick();};
 const count=()=>d.querySelectorAll('.move-list li').length;
 const goCount=()=>commands.filter(x=>x.startsWith('go ')).length;
 const move=async(a,b)=>{await click(`[data-square="${a}"]`);await click(`[data-square="${b}"]`);};
 const reply=async(uci,cp=40)=>{worker.emit(`info depth 12 score cp ${cp}`);worker.emit('bestmove '+uci);await tick();};
 return {w,d,click,count,goCount,move,reply,commands,copied:()=>copied,info:async line=>{worker.emit(line);await tick();}};
}

test('manual play: no automatic moves; one click per AI ply for either side; undo/redo each move',async t=>{
 const a=await app(t); await a.click('.setup-config .start-button'); await new Promise(r=>setTimeout(r,220));
 assert.equal(a.goCount(),0); assert.equal(a.count(),0);
 await a.click('.ai-step-button'); await a.click('.ai-step-button'); assert.equal(a.goCount(),1);
 await a.reply('e2e4'); assert.equal(a.count(),1); assert.equal(a.goCount(),1);
 await a.click('.ai-step-button'); await a.reply('e7e5',100); assert.equal(a.count(),2); assert.equal(a.goCount(),2);
 assert.match(a.d.querySelector('.evaluation-card').textContent,/白方略微劣势|白方小幅劣势|白方.*-1.0/);
 await a.click('.undo-button'); assert.equal(a.count(),1); assert.equal(a.goCount(),2);
 await a.click('.undo-button'); assert.equal(a.count(),0);
 await a.click('.redo-button'); assert.equal(a.count(),1);
 await a.click('.redo-button'); assert.equal(a.count(),2); assert.equal(a.goCount(),2);
 await a.move('g1','f3'); await a.move('b8','c6'); assert.equal(a.count(),4); assert.equal(a.goCount(),2);
 await a.click('.undo-button'); await a.move('d7','d6'); assert.equal(a.d.querySelector('.redo-button').disabled,true);
});

test('cancelled search cannot move after undo or review, and another search waits for cancellation',async t=>{
 const a=await app(t);await a.click('.setup-config .start-button');await a.move('e2','e4');
 await a.click('.ai-step-button');await a.click('.undo-button');assert.equal(a.count(),0);
 await a.click('.ai-step-button');assert.equal(a.goCount(),1);
 await a.reply('e7e5');assert.equal(a.count(),0);
 await a.click('.ai-step-button');await a.reply('d2d4');assert.equal(a.count(),1);
 await a.click('.ai-step-button');await a.click('.review-button');await a.reply('d7d5');assert.equal(a.count(),1);
 assert.equal(a.d.querySelector('.ai-step-button').disabled,true);
});

test('share is in the board toolbar, restores without auto-play and allows undo from first shared move',async t=>{
 const a=await app(t);assert.ok(a.d.querySelector('.control-panel .share-board-button'));
 await a.click('.setup-config .start-button');await a.move('e2','e4');await a.click('.share-board-button');
 const url=new URL(a.copied());assert.equal(url.searchParams.get('m'),'e2e4');assert.ok(a.d.querySelector('.share-link-result input').value.includes('fen='));
 const b=await app(t,url.search);assert.equal(b.count(),1);assert.equal(b.goCount(),0);
 assert.equal(b.d.querySelector('.auto-reply-controls, .setup-config, .board-resize, .play-message'),null);
 assert.equal(b.d.querySelector('.chance-side[data-turn]').dataset.side,'b');
 await b.click('.undo-button');assert.equal(b.count(),0);await b.click('.redo-button');assert.equal(b.count(),1);assert.equal(b.goCount(),0);
});

test('partial castling rights and FEN counters survive sharing and historical review',async t=>{
 const fen='r3k2r/8/8/8/8/8/8/R3K2R b Kq - 7 21';
 const a=await app(t,'?'+new URLSearchParams({fen,m:'e8d8',w:'b'}));
 await a.click('.share-board-button');assert.equal(new URL(a.copied()).searchParams.get('fen'),fen);
 await a.click('.review-button');assert.equal(a.d.querySelector('.ai-step-button').disabled,true);
 await a.click('.undo-button');await a.click('.ai-step-button');assert.ok(a.commands.includes('position fen '+fen));
});

test('AI mating move can be undone and restored without another search',async t=>{
 const fen='7k/8/5KQ1/8/8/8/8/8 w - - 0 1';
 const a=await app(t,'?'+new URLSearchParams({fen}));await a.click('.ai-step-button');await a.reply('g6g7');
 assert.equal(a.d.querySelector('main').dataset.phase,'over');
 assert.equal(a.d.querySelector('.auto-reply-controls, .setup-config, .board-resize'),null);
 assert.equal(a.d.querySelector('.chance-labels').textContent,'100.00%对局结果0.00%');
 assert.equal(a.d.querySelector('.chance-side[data-turn]'),null);
 await a.click('.undo-button');assert.equal(a.d.querySelector('main').dataset.phase,'playing');assert.equal(a.count(),0);
 await a.click('.redo-button');assert.equal(a.d.querySelector('main').dataset.phase,'over');assert.equal(a.goCount(),1);
});

test('setup edits mark shared layout stale; selection and flipping do not; sharing again refreshes it', async t => {
 const a=await app(t); await a.click('.share-board-button'); const old=a.copied();
 await a.click('[data-square="e2"]');
 assert.ok(a.d.querySelector('.share-link-result input'));
 await a.click('.flip-board-button');
 assert.ok(a.d.querySelector('.share-link-result input'));
 await a.click('[data-square="e4"]');
 assert.match(a.d.querySelector('.share-link-result [role="status"]').textContent,/已过期/);
 assert.equal(a.d.querySelector('.share-link-result input'),null);
 await a.click('.share-board-button');assert.notEqual(a.copied(),old);
 assert.ok(a.d.querySelector('.share-link-result input'));assert.equal(a.d.querySelector('.share-link-result.expired'),null);
 await a.click('input[name="turn"]:not(:checked)');
 assert.ok(a.d.querySelector('.share-link-result.expired'));
});

test('playing invalidates a link, review leaves it valid, undo restores the matching shared state', async t => {
 const a=await app(t);await a.click('.setup-config .start-button');await a.move('e2','e4');await a.click('.share-board-button');
 await a.click('.review-button');assert.ok(a.d.querySelector('.share-link-result input'));
 await a.click('.review-button:last-child');
 await a.click('.ai-step-button');await a.reply('e7e5');assert.ok(a.d.querySelector('.share-link-result.expired'));
 await a.click('.undo-button');assert.ok(a.d.querySelector('.share-link-result input'));
 await a.click('.redo-button');assert.ok(a.d.querySelector('.share-link-result.expired'));
});

test('return to live exits historical review in one click without changing the game', async t => {
 const a=await app(t);await a.click('.setup-config .start-button');await a.move('e2','e4');await a.move('e7','e5');
 await a.click('.review-button');await a.click('.review-button');
 assert.ok(a.d.querySelector('.review-banner'));assert.equal(a.d.querySelector('.ai-step-button').disabled,true);
 await a.click('.review-banner button');assert.equal(a.count(),2);
 assert.equal(a.d.querySelector('.review-banner'),null);assert.equal(a.d.querySelector('.ai-step-button').disabled,false);
 assert.match(a.d.querySelector('.ai-step-button').getAttribute('aria-label'),/白方/);
});


test('address bar follows moves and undo/redo without sharing or adding history entries', async t => {
 const a=await app(t);const length=a.w.history.length;
 await a.click('.setup-config .start-button');await a.move('e2','e4');
 assert.equal(new URL(a.w.location.href).searchParams.get('m'),'e2e4');
 await a.click('.ai-step-button');await a.reply('e7e5');
 const current=a.w.location.href;
 assert.equal(new URL(current).searchParams.get('m'),'e2e4,e7e5');
 await a.click('.review-button');assert.equal(a.w.location.href,current);
 await a.click('.undo-button');assert.equal(new URL(a.w.location.href).searchParams.get('m'),'e2e4');
 await a.click('.redo-button');assert.equal(a.w.location.href,current);
 assert.equal(a.w.history.length,length);assert.equal(a.copied(),'');
 const b=await app(t,new URL(current).search);assert.equal(b.count(),2);assert.equal(b.goCount(),0);
 assert.equal(b.w.location.search,new URL(current).search);
});

test('address bar follows setup edits and removes stale parameters for invalid layouts', async t => {
 const a=await app(t);const original=a.w.location.href;
 await a.move('e2','e4');assert.notEqual(a.w.location.href,original);
 assert.ok(new URL(a.w.location.href).searchParams.get('fen').includes('4P3'));
 await a.click('.setup-presets .ghost-button');
 assert.equal(a.d.querySelector('.share-board-button').disabled,true);
 assert.equal(new URL(a.w.location.href).searchParams.has('fen'),false);
});

test('mobile settings return to the unfinished board with the selected tray piece intact', async t => {
  const { d, w, click } = await app(t, '', { mobile: true });
  assert.equal(d.querySelector('main[data-setup-settings]'), null);
  await click('[data-square="e1"]');
  await click('.bottom .tray-return-target');
  await click('.bottom .tray-piece:first-child');
  await click('.open-setup-settings');
  assert.ok(d.querySelector('main[data-setup-settings]'));
  await click('.back-to-board');
  assert.equal(d.querySelector('main[data-setup-settings]'), null);
  assert.equal(d.querySelector('main').dataset.phase, 'setup');
  assert.equal(d.querySelectorAll('.chessboard .board-piece').length, 31);
  assert.equal(d.querySelector('[data-square="e1"] .board-piece'), null);
  assert.ok(d.querySelector('.start-button').disabled);
  assert.equal(new URL(w.location.href).searchParams.has('fen'), false);
  assert.equal(d.querySelector('.bottom .tray-piece:first-child').getAttribute('aria-pressed'), 'true');
  await click('[data-square="e1"]');
  assert.ok(d.querySelector('[data-square="e1"] .board-piece'));
  assert.equal(d.querySelector('.start-button').disabled, false);
});

test('mobile browser Back keeps the edited position, turn and time in the URL and in play', async t => {
  const { d, w, click, move, commands } = await app(t, '', { mobile: true });
  await move('e2', 'e4');
  const placement = new URL(w.location.href).searchParams.get('fen').split(' ')[0];
  await click('.open-setup-settings');
  assert.ok(d.querySelector('main[data-setup-settings]'));
  await click('input[name="turn"]:not(:checked)');
  const slider = d.querySelector('.time-control input[type="range"]');
  Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, 'value').set.call(slider, '2400');
  slider.dispatchEvent(new w.Event('input', { bubbles: true }));
  await tick();
  w.history.back();
  await tick();
  assert.equal(d.querySelector('main[data-setup-settings]'), null);
  assert.equal(d.querySelector('main').dataset.phase, 'setup');
  const params = new URL(w.location.href).searchParams;
  assert.equal(params.get('fen'), placement + ' b - - 0 1');
  assert.equal(params.get('mt'), '2400');
  await click('.start-button');
  assert.equal(d.querySelector('main').dataset.phase, 'playing');
  assert.equal(d.querySelector('.chance-side[data-turn]').dataset.side, 'b');
  assert.ok(d.querySelector('[data-square="e4"] .board-piece'));
  await click('.ai-step-button');
  assert.ok(commands.includes('go movetime 2400'));
});

test('mobile settings focus the back button and return focus to the opener on Escape', async t => {
  const { d, w, click } = await app(t, '', { mobile: true });
  await click('.open-setup-settings');
  assert.ok(d.activeElement.matches('.back-to-board'));
  await click('.coach-entry');
  d.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await tick();
  assert.equal(d.querySelector('.coach-panel.open'), null);
  assert.ok(d.querySelector('main[data-setup-settings]'));
  d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await tick();
  assert.equal(d.querySelector('main[data-setup-settings]'), null);
  assert.ok(d.activeElement.matches('.open-setup-settings'));
});

test('auto-play takes the current side immediately and keeps it until cancelled on the other turn', async t => {
  const a = await app(t);
  const auto = () => a.d.querySelector('.ai-auto-button');
  await a.click('.start-button');
  await a.move('e2', 'e4');
  assert.equal(auto().getAttribute('aria-pressed'), 'false');
  assert.match(auto().getAttribute('aria-label'), /黑方/);
  await a.click('.ai-auto-button');
  assert.equal(a.goCount(), 1);
  await a.reply('e7e5');
  assert.equal(auto().getAttribute('aria-pressed'), 'true');
  assert.match(auto().textContent, /取消自动/);
  assert.match(auto().querySelector('img').src, /b-p.png$/);
  assert.equal(a.goCount(), 1);
  await a.move('g1', 'f3');
  assert.equal(a.goCount(), 2);
  await a.reply('b8c6');
  await a.click('.ai-auto-button');
  assert.equal(auto().getAttribute('aria-pressed'), 'false');
  await a.move('f1', 'b5');
  assert.equal(a.count(), 5);
  assert.equal(a.goCount(), 2);
  await a.move('a7', 'a6');
  assert.equal(a.count(), 6);
});

test('cancelling while thinking discards the pending move and allows restarting at the same position', async t => {
  const a = await app(t);
  await a.click('.start-button');
  await a.click('.ai-auto-button');
  assert.equal(a.goCount(), 1);
  await a.click('.ai-auto-button');
  assert.equal(a.commands.at(-1), 'stop');
  await a.reply('d2d4');
  assert.equal(a.count(), 0);
  assert.equal(a.d.querySelector('.play-message'), null);
  await a.click('.ai-auto-button');
  assert.equal(a.goCount(), 2);
  await a.reply('e2e4');
  await a.click('.review-button');
  assert.ok(a.d.querySelector('.ai-auto-button').disabled);
  await a.click('.review-banner button');
  await a.move('e7', 'e5');
  assert.equal(a.goCount(), 3);
  await a.reply('g1f3');
  assert.equal(a.count(), 3);
});

test('the in-game button can cancel setup auto-play without stopping a one-off move for the user', async t => {
  const a = await app(t);
  await a.click('.auto-reply-toggle input');
  await a.click('.start-button');
  assert.match(a.d.querySelector('.ai-auto-button').getAttribute('aria-label'), /黑方/);
  await a.click('.ai-step-button');
  await a.click('.ai-auto-button');
  await a.reply('e2e4');
  assert.equal(a.count(), 1);
  assert.equal(a.goCount(), 1);
  assert.equal(a.d.querySelector('.ai-auto-button').getAttribute('aria-pressed'), 'false');
});

test('automatic replies are set before play and exiting discards pending AI moves', async t => {
 const a=await app(t);
 await a.click('.auto-reply-toggle input');
 assert.equal(a.goCount(),0);
 await a.click('.start-button');
 assert.equal(a.d.querySelector('.auto-reply-controls'),null);
 await a.move('e2','e4');assert.equal(a.goCount(),1);
 await a.reply('e7e5');assert.equal(a.count(),2);assert.equal(a.goCount(),1);
 await a.move('g1','f3');assert.equal(a.goCount(),2);
 await a.click('.position-reset-actions button:last-child');await a.reply('b8c6');
 assert.equal(a.d.querySelector('main').dataset.phase,'setup');
 assert.ok(a.d.querySelector('[data-square="b8"] .board-piece'));
 assert.ok(a.d.querySelector('[data-square="f3"] .board-piece'));
});

test('playing black lets AI open as white; undo pauses without changing the configured mode', async t => {
 const a=await app(t);
 await a.click('.auto-reply-toggle input');
 const side=a.d.querySelector('.auto-reply-controls select');side.value='b';side.dispatchEvent(new a.w.Event('change',{bubbles:true}));await tick();
 assert.equal(a.goCount(),0);
 await a.click('.start-button');assert.equal(a.goCount(),1);
 await a.reply('e2e4');assert.equal(a.goCount(),1);
 await a.move('e7','e5');assert.equal(a.goCount(),2);
 await a.reply('g1f3');assert.equal(a.count(),3);
 await a.click('.undo-button');assert.equal(a.count(),2);assert.equal(a.goCount(),2);
 await a.click('.redo-button');assert.equal(a.count(),3);assert.equal(a.goCount(),2);
 await a.move('b8','c6');assert.equal(a.goCount(),3);
});

test('review cancels an automatic reply and returning live does not restart it', async t => {
 const a=await app(t);await a.click('.auto-reply-toggle input');await a.click('.start-button');
 await a.move('e2','e4');assert.equal(a.goCount(),1);
 await a.click('.review-button');await a.reply('e7e5');assert.equal(a.count(),1);
 await a.click('.review-banner button');assert.equal(a.goCount(),1);
 await a.click('.ai-step-button');await a.reply('e7e5');
 await a.move('g1','f3');assert.equal(a.goCount(),3);
});

test('win chances precede collapsed material and stay outside a disclosure', async t => {
 const a=await app(t);const insights=a.d.querySelector('.board-insights');
 assert.equal(insights.tagName,'SECTION');
 const dashboard=insights.querySelector('.position-dashboard');
 assert.ok(dashboard.querySelector('.win-chance').compareDocumentPosition(dashboard.querySelector('.material-details')) & a.w.Node.DOCUMENT_POSITION_FOLLOWING);
 assert.equal(dashboard.querySelector('.material-details').open,false);
});

test('one tool panel serves setup, play, review and editing the latest position', async t => {
  const a = await app(t);
  const panel = a.d.querySelector('.control-panel');
  const board = a.d.querySelector('.board-wrap');
  const assertLayout = selectors => {
    assert.equal(a.d.querySelector('.board-wrap'), board);
    assert.equal(a.d.querySelector('.control-panel'), panel);
    assert.equal(a.d.querySelectorAll('.win-chance').length, 1);
    if (a.d.querySelector('main').dataset.phase !== 'setup') {
      assert.equal(a.d.querySelector('.setup-config, .auto-reply-controls, .board-resize, .lang-toggle, .config-summary-bar, .board-insights, .coach-collapsed, footer'), null);
      assert.equal(a.d.querySelector('input[type="range"], input[type="radio"], select, [role="switch"]'), null);
      assert.ok(panel.querySelector('dialog:not([open]) .move-list'));
    }
    assert.equal(a.d.querySelector('.coach-panel.open'), null);
    for (const selector of selectors) assert.ok(panel.querySelector(selector), selector);
  };

  assertLayout(['.flip-board-button', '.setup-presets', '.turn-options', '.start-button', '.share-board-button']);
  assert.equal(panel.querySelectorAll('.piece-trays .tray-piece').length, 12);
  await a.click('[data-square="e1"]');
  assert.equal(panel.querySelectorAll('.tray-return-target').length, 1);
  await a.click('.bottom .tray-return-target');
  assert.equal(panel.querySelector('.start-button').disabled, true);
  await a.click('.bottom .tray-piece:first-child');
  await a.click('[data-square="e1"]');
  assert.equal(panel.querySelector('.start-button').disabled, false);
  await a.click('.start-button');
  assertLayout(['.ai-step-button', '.undo-button', '.redo-button', '.history-action-row', '.share-board-button']);
  assert.equal(panel.querySelector('.undo-button').textContent.trim(), '悔棋');
  assert.equal(panel.querySelector('.redo-button').textContent.trim(), '恢复');
  assert.equal(panel.querySelectorAll('.piece-trays').length, 0);
  await a.move('e2', 'e4');
  await a.click('.review-button');
  assertLayout(['.review-banner', '.history-action-row', '.position-reset-actions']);
  await a.click('.review-banner button');
  await a.click('.position-reset-actions button:last-child');
  assertLayout(['.piece-trays', '.turn-options', '.start-button']);
  assert.ok(board.querySelector('[data-square="e4"] .board-piece'));
  assert.ok(panel.querySelector('.turn-options label:last-child input').checked);
});

test('setup drags remove only on an off-board release and never during play', async t => {
  const { w, d, click } = await app(t);
  const grid = d.querySelector('.chessboard');
  grid.getBoundingClientRect = () => new w.DOMRect(10, 10, 400, 400);
  const source = grid.querySelector('[data-square="e2"]');
  source.setPointerCapture = () => {};
  const pointer = (type, x, y) => source.dispatchEvent(new w.PointerEvent(type, {
    bubbles: true, isPrimary: true, pointerId: 1, clientX: x, clientY: y,
  }));
  const dragOutside = async () => {
    pointer('pointerdown', 235, 335);
    pointer('pointermove', 420, 335);
    await tick();
    assert.ok(source.querySelector('.board-piece'));
  };

  await dragOutside();
  assert.match(d.querySelector('.drag-preview').textContent, /松手移除/);
  w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape' }));
  pointer('pointerup', 420, 335);
  await tick();
  assert.ok(source.querySelector('.board-piece'));
  assert.equal(d.querySelector('.drag-preview'), null);

  await dragOutside();
  pointer('pointerup', 235, 235);
  await tick();
  assert.ok(grid.querySelector('[data-square="e4"] .board-piece'));
  assert.equal(source.querySelector('.board-piece'), null);

  await click('.standard-setup-button');
  await dragOutside();
  pointer('pointerup', 420, 335);
  await tick();
  assert.equal(source.querySelector('.board-piece'), null);
  assert.equal(d.querySelector('.bottom .tray-piece:last-child .piece-count').textContent, '×1');

  await click('.standard-setup-button');
  await click('.start-button');
  await dragOutside();
  pointer('pointerup', 420, 335);
  await tick();
  assert.ok(source.querySelector('.board-piece'));
  assert.equal(d.querySelector('.drag-preview'), null);
});

test('win bar shows complementary hundredths before the play buttons, including live search and review', async t => {
  const a = await app(t);
  const check = (white, black, source) => {
    const bar = a.d.querySelector('.win-chance');
    assert.equal(a.d.querySelectorAll('.win-chance').length, 1);
    assert.deepEqual([...bar.querySelectorAll('strong')].map(el => el.textContent), [white + '%', black + '%']);
    assert.ok(bar.textContent.includes(source));
    const track = bar.querySelector('[role="progressbar"]');
    assert.equal(Number(track.getAttribute('aria-valuenow')), Number(white));
    assert.equal(track.getAttribute('aria-label'), '白方胜算 ' + white + '%，黑方胜算 ' + black + '%');
    assert.equal(parseFloat(track.firstChild.style.width), Number(white));
  };
  check('50.00', '50.00', '子力估算');
  await a.click('.start-button');
  const controls = a.d.querySelector('.board-controls');
  assert.ok(controls.firstElementChild.matches('.win-chance'));
  await a.click('.ai-step-button');
  await a.info('info depth 5 score cp 37');
  check('53.85', '46.15', '引擎估算');
  assert.equal(a.count(), 0);
  await a.info('info depth 6 score cp 120 upperbound');
  check('53.85', '46.15', '引擎估算');
  await a.reply('e2e4', 40);
  check('54.16', '45.84', '引擎估算');
  await a.click('.ai-step-button');
  await a.info('info depth 9 score cp 100');
  check('39.73', '60.27', '引擎估算');
  await a.click('.review-button');
  check('50.00', '50.00', '子力估算');
  await a.reply('d7d5', 50);
  await a.click('.review-banner button');
  check('54.16', '45.84', '引擎估算');
  await a.move('d7','d5');
  check('50.00', '50.00', '子力估算');
  await a.move('e4','d5');
  check('60.27', '39.73', '子力估算');
  await a.click('.undo-button');
  check('50.00', '50.00', '子力估算');
});

test('compact odds use one pawn per side and mark the turn of the displayed position', async t => {
  const a = await app(t);
  const bar = () => a.d.querySelector('.win-chance');
  const checkTurn = (color, label) => {
    const active = bar().querySelectorAll('[data-turn]');
    assert.equal(active.length, 1);
    assert.equal(active[0].dataset.side, color);
    assert.match(active[0].querySelector('img').src, new RegExp(color + '-p.png$'));
    assert.equal(bar().querySelector('[role=status]').textContent, label);
  };
  assert.equal(bar().querySelectorAll('.chance-piece').length, 2);
  assert.equal(bar().querySelector('[data-turn]'), null);
  await a.click('.start-button');
  assert.equal(a.d.querySelector('.turn-banner'), null);
  assert.equal(a.d.querySelector('.ai-step-button').textContent, 'AI 走一步');
  assert.doesNotMatch(bar().querySelector('.chance-labels').textContent, /白方|黑方/);
  checkTurn('w', '白方行棋');
  await a.move('e2','e4');
  checkTurn('b', '黑方行棋');
  await a.click('.flip-board-button');
  checkTurn('b', '黑方行棋');
  await a.click('.review-button');
  checkTurn('w', '白方行棋');
  await a.click('.review-banner button');
  checkTurn('b', '黑方行棋');
  await a.click('.undo-button');
  checkTurn('w', '白方行棋');
});
