"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type Locale = "zh" | "en";

export type TranslateFn = (
  key: string,
  params?: Record<string, string | number>,
) => string;

const STORAGE_KEY = "locale";

const zh: Record<string, string> = {
  "action.aiStepFor": "AI 替{side}走一步",
  "action.more": "更多操作",
  "action.endPlay": "结束推演并返回摆棋",
  "action.close": "关闭",
  "action.returnLive": "返回当前棋局",
  "coach.focus": "专注聊天",
  "coach.returnBoard": "返回棋盘",
  "coach.stop": "停止回复",
  "coach.retry": "重试",
  "coach.stopped": "已停止回复",
  "coach.width": "教练面板宽度",
  "coach.contextMove": "第 {ply} 步 · {move}",
  "coach.contextSetup": "当前摆棋局面",
  "coach.expand": "展开教练",
  "coach.latest": "暂无点评，展开后可提问",
  "coach.source": "针对第 {ply} 步 · {move}",
  "share.show": "查看分享链接",
  // meta
  "meta.title": "逆转棋局 · AI 国际象棋推演",
  "meta.titleShort": "逆转棋局",
  // brand
  "brand.name": "逆转棋局",
  "brand.tagline": "POSITION LAB",
  "brand.homeAria": "逆转棋局首页",
  // engine states
  "engine.loading": "引擎载入中",
  "engine.ready": "Stockfish 17.1 已就绪",
  "engine.thinking": "Stockfish 正在思考",
  "engine.error": "引擎不可用",
  // hero
  "hero.eyebrow": "CUSTOM CHESS SCENARIO",
  "hero.titleLead": "摆下残局，",
  "hero.titleEm": "推演逆转。",
  "hero.copy":
    "自由布置棋子，手动推演双方，或点击「AI 走一步」让引擎代走当前一手。",
  // stepper
  "stepper.aria": "操作步骤",
  "stepper.place": "布置棋子",
  "stepper.side": "选择先手",
  "stepper.start": "开始推演",
  // turn banner
  "turn.setup": "摆棋模式",
  "turn.over": "对局结束",
  "turn.current": "{side}行棋",
  "mode.manual": "手动 / AI 单步",
  "mode.help": "双方都可手动走棋；AI 每次只替当前轮走方走一步。",
  "action.aiStep": "AI 走一步",
  "action.thinking": "AI 思考中",
  "action.auto": "自动执棋",
  "action.stopAuto": "取消自动",
  "action.autoFor": "让 AI 自动执棋，每次轮到{side}时走棋",
  "action.stopAutoFor": "取消自动执棋，手动走{side}",
  "share.link": "分享链接（可手动复制）",
  "share.expired": "当前局面或设置已变化，分享链接已过期，请重新点击分享。",
  "turn.ai": "AI 回合",
  "turn.you": "你的回合",
  // flip
  "flip.aria": "翻转棋盘视角，仅改变显示方向",
  "flip.title": "仅改变棋盘观看方向，不会重置棋局",
  "flip.label": "翻转视角",
  // presets
  "preset.title": "选择起始棋盘",
  "preset.hint": "之后仍可自由增删、移动棋子",
  "preset.empty": "空棋盘",
  "preset.standard": "标准开局",
  // board actions
  "action.changeGame": "改变棋局",
  "action.undo": "悔棋",
  "action.redo": "恢复",
  "action.review": "回看棋谱",
  "action.prev": "上一步",
  "action.next": "下一步",
  "action.resetSetup": "重摆开局",
  "action.resetFromCurrent": "从当前局面重摆",
  "action.share": "分享棋局",
  "action.shareTitle": "复制包含本局的链接（起始局面 + 行棋记录），对方打开即可续下或悔棋",
  "action.shareSetup": "分享布局",
  "action.shareSetupTitle": "复制包含当前摆法的链接，对方打开即开始推演",
  "review.idle": "回看不会改变棋局",
  "review.active": "正在回看 {ply}/{total} 步",
  // control panel
  "panel.configLabel": "MATCH CONFIGURATION",
  "panel.setupHeading": "对局设置",
  "panel.statusHeading": "局面状态",
  // selection toolbar
  "select.selected": "已选中 {square}",
  "select.hint": "点另一个格子移动；有棋子时会交换位置",
  "select.cancelAria": "取消选择",
  "select.return": "放回棋子库",
  // edit hint
  "editHint.title": "摆棋提示",
  "editHint.body": "点选棋子后点格子摆放，拖出棋盘即可移除",
  // setup config
  "config.winnerLegend": "希望哪方获胜？",
  "config.winnerHelp": "Stockfish 将控制这一方，并始终寻找最佳着法。",
  "config.turnLegend": "接下来谁走？",
  "config.turnWhite": "白方先走",
  "config.turnBlack": "黑方先走",
  "config.timeLegend": "AI 思考时间",
  "config.timeValue": "{seconds} 秒",
  "config.timeFast": "快速",
  "config.timeDeep": "深入",
  // validation box
  "validate.notReady": "局面尚未就绪",
  "validate.ready": "局面可以开始",
  "validate.ok": "基础合法性检查已通过",
  // validatePosition keys
  "validate.oneKing": "双方必须各有且只有一个王",
  "validate.kingsAdjacent": "两个王不能相邻",
  "validate.pawnRank": "兵不能摆在第一排或第八排",
  "validate.bothInCheck": "双方的王不能同时被将军",
  "validate.wrongSideCheck": "未轮到走的一方不能正处于被将军状态",
  "validate.invalid": "当前摆法无法构成合法局面",
  // start button
  "start.label": "开始推演",
  "start.white": "白先",
  "start.black": "黑先",
  "action.backToBoard": "返回摆棋",
  // play status
  "eval.label": "ENGINE EVALUATION",
  "eval.note": "白方视角 · 最近一次 AI 搜索评估",
  "side.aiControl": "AI 控制",
  "side.youSimulate": "你模拟",
  "moves.heading": "行棋记录",
  "moves.count": "{count} 步",
  "moves.empty": "第一步尚未落下",
  // footer
  "footer.note": "仅用于自定义残局研究与本地推演",
  "footer.engine": "Stockfish 17.1 · GPLv3 · 无法保证理论败势逆转",
  // dynamic messages
  "msg.loadedStandard": "已加载标准开局，可直接开始或继续调整",
  "msg.loadedStandardFull": "已加载标准开局：32 枚棋子就位，白方先走",
  "msg.simulateTurn": "手动走棋，或让 AI 替{side}走一步",
  "msg.engineIllegal": "引擎返回了无法执行的棋步",
  "msg.pawnRankPlace": "兵不能放在第一排或第八排",
  "msg.pawnRankMove": "兵不能移动到第一排或第八排",
  "msg.pieceUsedUp": "{color}{name}已经全部用完",
  "msg.piecePlaced": "{color}{name}已放到 {square}，可继续选择棋子",
  "msg.swapped": "已交换 {from} 与 {to} 的棋子",
  "msg.moved": "已将棋子从 {from} 移到 {to}",
  "msg.selectedSquare": "{square} {color}{name} · 点格移动，拖出棋盘移除",
  "msg.reviewingBlocked": "正在回看第 {ply}/{total} 步，请用“下一步”回到当前局面",
  "msg.illegalMove": "这不是一个合法棋步；兵不能后退",
  "msg.evalWaitingReeval": "AI 再次走棋时更新评估",
  "msg.moveValid": "已落子，等待下一步操作",
  "msg.moveValidateFail": "走法校验失败，请重新选择棋子",
  "msg.evalWaiting": "等待引擎评估",
  "msg.positionLocked": "局面已就绪，手动落子或点「AI 走一步」",
  "msg.pleaseSimulate": "请先模拟{side}落子",
  "msg.initFailed": "局面初始化失败，请检查摆法",
  "msg.cleared": "棋盘已清空，重新布置残局",
  "msg.restoredSetup": "已恢复本局开始前的摆法，可重新调整",
  "msg.backToSetup": "已返回摆棋模式",
  "msg.shareCopied": "分享链接已复制，粘贴给对方即可续下或悔棋",
  "msg.shareCopyFail": "复制失败，请复制下方分享链接",
  "msg.sharedInvalid": "分享链接无效，已回到默认摆棋",
  "msg.setCurrentStart": "已将当前最新局面设为新起点，可继续摆棋",
  "msg.nothingToUndo": "还没有可以撤销的棋步",
  "msg.undone": "已撤销上一步，可手动改走或让 AI 重算",
  "msg.alreadyLatest": "已经恢复到最新一步",
  "msg.redoFail": "前进记录无法恢复，请重新落子",
  "msg.redoneAi": "已前进，AI 将重新回应",
  "msg.redoneTurn": "已恢复一步，等待下一步操作",
  "msg.reviewStart": "已经回看到本局起始位置",
  "msg.reviewAtStart": "正在回看起始位置 · 共 {total} 步",
  "msg.reviewPly": "正在回看第 {ply}/{total} 步 · {move}",
  "msg.atLatest": "已经位于最新局面",
  "msg.backToCurrent": "已回到当前局面 · 最近一步 {move}",
  "msg.backToCurrentPlain": "已回到当前局面",
  "msg.cancelSelectContinue": "已取消选择，可继续摆棋",
  "msg.returnedToTray": "{color}{name}已放回棋子库",
  "msg.engineLoadFail": "引擎未能载入，请刷新页面重试",
  "msg.engineLoadFailStockfish": "Stockfish 载入失败，请刷新页面重试",
  "msg.aiCalculating": "{side} AI 正在计算最佳走法…",
  // colors & pieces
  "color.white": "白",
  "color.black": "黑",
  "piece.k": "王",
  "piece.q": "后",
  "piece.r": "车",
  "piece.b": "象",
  "piece.n": "马",
  "piece.p": "兵",
  // sides
  "side.white": "白方",
  "side.black": "黑方",
  // move label & endings
  "moveLabel": "{side} · {san}",
  "ending.checkmate": "{winner}将死获胜",
  "ending.stalemate": "逼和",
  "ending.threefold": "三次重复，和棋",
  "ending.insufficient": "子力不足，和棋",
  "ending.fifty": "五十回合规则，和棋",
  "ending.draw": "和棋",
  "ending.over": "对局结束",
  // chance source
  "chance.moveCount": "{count} 步",
  "chance.result": "对局结果",
  "chance.engine": "引擎估算",
  "chance.material": "子力估算",
  // evaluation
  "eval.waiting": "等待局面",
  "eval.mateWin": "白方可强制将死 · M{n}",
  "eval.mateLoss": "白方将被强制将死 · M{n}",
  "eval.bigAdv": "白方明显优势 · +{n}",
  "eval.slightAdv": "白方稍优 · +{n}",
  "eval.bigDis": "白方明显劣势 · {n}",
  "eval.slightDis": "白方稍劣 · {n}",
  "eval.equal": "局面接近均势 · {sign}{n}",
  // donate
  "donate.entry": "☕ 请作者喝杯咖啡",
  "donate.title": "请作者喝杯咖啡 ☕",
  "donate.subtitle": "如果这个小工具帮到了你，可以请作者喝杯咖啡。",
  "donate.channelGroup": "支付方式",
  "donate.alipay": "支付宝",
  "donate.wechat": "微信支付",
  "donate.scanAlipay": "打开支付宝扫一扫",
  "donate.scanWechat": "打开微信扫一扫",
  "donate.fallbackHint": "没有自动打开？请使用支付宝 / 微信扫码",
  "donate.close": "关闭",
  "donate.qrAria": "{channel}收款码",
  // ai coach
  "coach.entry": "🧠 AI 教练",
  "coach.openAria": "打开 AI 教练",
  "coach.title": "AI 教练",
  "coach.subtitle": "向 AI 提问这步棋为什么这么走",
  "coach.close": "关闭",
  "coach.messagesAria": "AI 教练对话记录",
  "coach.inputAria": "向 AI 教练提问",
  "coach.placeholder": "问问这步棋为什么这么走…",
  "coach.send": "发送",
  "coach.clear": "清空对话",
  "coach.thinking": "正在思考…",
  "coach.thinkSeconds": "已思考 {seconds} 秒",
  "coach.unconfiguredTitle": "还没有配置 AI",
  "coach.unconfiguredCopy":
    "填入你自己的 OpenAI 兼容服务（Base URL、API Key、模型名），AI 就能结合当前棋局为你讲棋。",
  "coach.unconfiguredCta": "去设置",
  "coach.noMoves": "对局开始后，就可以在这里向 AI 提问。",
  "coach.quickAria": "快捷提问",
  "coach.quick.explain": "解释上一步",
  "coach.quick.evaluate": "局面评价",
  "coach.quick.suggest": "我该走什么？",
  "coach.quick.explainQ": "为什么走 {san}？这步棋的目的和影响是什么？",
  "coach.quick.evaluateQ": "评价一下当前局面：双方的优势、弱点与后续计划。",
  "coach.quick.suggestQ": "轮到我走了，我该走什么？给出首选着法和理由。",
  "coach.briefTag": "♟ 自动简评",
  "coach.settings.title": "AI 服务设置",
  "coach.settings.baseUrl": "Base URL",
  "coach.settings.baseUrlHint":
    "OpenAI Chat Completions 兼容端点（含版本号），例如 https://open.bigmodel.cn/api/coding/paas/v4（智谱 Coding Plan）或 https://api.deepseek.com/v1",
  "coach.settings.apiKey": "API Key",
  "coach.settings.apiKeyHint":
    "仅保存在本浏览器（localStorage），请求直连你填写的服务商，本站服务器不经手。",
  "coach.settings.model": "模型",
  "coach.settings.reasoning": "AI 思考程度",
  "coach.settings.reasoningDefault": "跟随模型默认",
  "coach.settings.reasoningOff": "关闭思考",
  "coach.settings.reasoningLow": "低 · low",
  "coach.settings.reasoningHigh": "高 · high",
  "coach.settings.reasoningMax": "最高 · max",
  "coach.settings.reasoningRequired": "GLM-5.3 系列无法关闭思考。选择「关闭思考」时实际使用 low；想减少等待请选择低。",
  "coach.settings.reasoningHint": "关闭思考可减少等待，程度越高通常耗时越长。需要模型及服务商支持这些选项；不兼容时可选「跟随模型默认」。",
  "coach.settings.autoBrief": "每走一步自动简评",
  "coach.settings.autoBriefHint":
    "开启后你和 AI 每走一步都会自动请求一次 1-2 句点评，消耗你的 API 额度；面板收起时也在后台评，点评累积在对话里。",
  "coach.settings.save": "保存设置",
  "coach.settings.test": "测试连接",
  "coach.settings.testing": "正在测试…",
  "coach.test.ok": "✓ 连接成功，配置可用",
  "coach.error.storage": "设置无法写入本浏览器存储（可能处于隐私模式），刷新页面后将丢失。",
  "coach.back": "返回对话",
  "coach.error.network": "网络请求失败：请检查网络；若网络正常，可能是该服务商不允许浏览器直连（CORS）。",
  "coach.error.invalidKey": "API Key 无效或没有权限（401/403）。",
  "coach.error.badUrl": "端点或模型不存在（404）：请检查 Base URL 与模型名。",
  "coach.error.rate": "请求过于频繁或额度不足（429）。",
  "coach.error.server": "服务商暂时不可用，请稍后再试。",
  "coach.error.responseApi":
    "该端点是 OpenAI Response 协议，不是 Chat Completions：请改填兼容地址（智谱用 https://open.bigmodel.cn/api/coding/paas/v4）。",
  "coach.error.badResponse": "服务商返回了无法解析的内容。",
  "coach.error.thinkingOnly":
    "模型把输出额度全部花在了思考上，没有返回正文；自动加大额度重试后仍为空。请再试一次，或在设置中换一个更快的模型。",
  // 移动端：推演开始后折叠的配置摘要条
  "summary.wins": "{side}胜",
  "summary.whiteFirst": "白先",
  "summary.blackFirst": "黑先",
  "summary.time": "AI {seconds}s/步",
  "summary.standardLayout": "标准布局",
  "summary.customLayout": "自定义布局",
  "summary.reconfig": "重新配置",
  "summary.reconfigAria": "展开配置菜单",
  // 移动端：棋盘高度滑杆
  "resize.label": "棋盘大小",
  "resize.auto": "自动",
  "resize.aria": "拖动调整棋盘高度",
  // 移动端：AI 教练聊天面板
  "coach.collapse": "收起",
  "coach.collapseAria": "收起 AI 教练面板",
  // piece tray
  "tray.releaseRemove": "松手移除",
  "tray.returnAria": "将已选中的{color}{name}放回棋子库",
  "tray.notHereAria": "此处是{side}棋子库，已选棋子不能放在这里",
  "tray.whiteName": "白方棋子库",
  "tray.blackName": "黑方棋子库",
  "tray.returnHint": "点这里放回已选棋子",
  "tray.otherSide": "已选棋子属于另一方",
  "tray.tapDrag": "点按或拖动",
  "tray.cancelled": "已取消选择",
  "tray.picked": "已拿起{color}{name}，点击棋盘放置",
  "tray.pieceRemainingAria": "{color}{name}，剩余{remaining}枚",
  // position dashboard
  "dash.aria": "双方子力与胜率",
  "dash.heading": "胜率估计",
  "dash.materialDetails": "查看双方子力",
  "autoReply.label": "AI 自动应手",
  "autoReply.side": "我执",
  "autoReply.hint": "AI 替对方走棋。悔棋或回看时暂停，继续走棋后恢复。",
  "dash.materialDelta": "子力差 {value}",
  "dash.sidePiecesAria": "{side}当前棋子",
  "dash.noPieces": "暂无棋子",
  "dash.chanceLabel": "胜算估计",
  "dash.chanceAria": "白方胜算 {w}%，黑方胜算 {b}%",
  "dash.note": "胜率估计由引擎评分或子力差换算，和棋按双方各 50% 显示。",
  // chess board
  "board.aria": "国际象棋棋盘",
  "board.squarePiece": "{square} {color}{name}",
  "board.squareEmpty": "{square} 空",
  // language toggle
  "lang.toggleAria": "切换语言",
};

const en: Record<string, string> = {
  "action.aiStepFor": "AI for {side}",
  "action.more": "More actions",
  "action.endPlay": "End game and return to setup",
  "action.close": "Close",
  "action.returnLive": "Return to live game",
  "coach.focus": "Focus on chat",
  "coach.returnBoard": "Back to board",
  "coach.stop": "Stop response",
  "coach.retry": "Retry",
  "coach.stopped": "Response stopped",
  "coach.width": "Coach panel width",
  "coach.contextMove": "Ply {ply} · {move}",
  "coach.contextSetup": "Current setup",
  "coach.expand": "Open coach",
  "coach.latest": "No commentary yet. Open to ask a question.",
  "coach.source": "About ply {ply} · {move}",
  "share.show": "Show share link",
  // meta
  "meta.title": "Chess Reversal · AI Endgame Lab",
  "meta.titleShort": "Chess Reversal",
  // brand
  "brand.name": "Chess Reversal",
  "brand.tagline": "POSITION LAB",
  "brand.homeAria": "Chess Reversal home",
  // engine states
  "engine.loading": "Loading engine…",
  "engine.ready": "Stockfish 17.1 ready",
  "engine.thinking": "Stockfish is thinking…",
  "engine.error": "Engine unavailable",
  // hero
  "hero.eyebrow": "CUSTOM CHESS SCENARIO",
  "hero.titleLead": "Set up the endgame, ",
  "hero.titleEm": "engineer the reversal.",
  "hero.copy":
    "Set up a position, play either side yourself, or click AI move to let the engine play the next move.",
  // stepper
  "stepper.aria": "Steps",
  "stepper.place": "Place pieces",
  "stepper.side": "Choose first mover",
  "stepper.start": "Start analysis",
  // turn banner
  "turn.setup": "Setup mode",
  "turn.over": "Game over",
  "turn.current": "{side} to move",
  "mode.manual": "Manual / AI step",
  "mode.help": "Play either side manually. AI plays one move for the side to move when clicked.",
  "action.aiStep": "AI move",
  "action.thinking": "Thinking",
  "action.auto": "Auto",
  "action.stopAuto": "Cancel",
  "action.autoFor": "Let AI play every move for {side}",
  "action.stopAutoFor": "Cancel automatic play for {side}",
  "share.link": "Share link (copy manually)",
  "share.expired": "The position or settings changed. This share link is out of date. Click Share again.",
  "turn.ai": "AI's turn",
  "turn.you": "Your turn",
  // flip
  "flip.aria": "Flip board view (display only)",
  "flip.title": "Only changes the viewing angle; does not reset the game",
  "flip.label": "Flip view",
  // presets
  "preset.title": "Choose a starting board",
  "preset.hint": "You can still add, remove or move pieces afterwards",
  "preset.empty": "Empty board",
  "preset.standard": "Standard opening",
  // board actions
  "action.changeGame": "Change game",
  "action.undo": "Undo",
  "action.redo": "Redo",
  "action.review": "Review moves",
  "action.prev": "Previous",
  "action.next": "Next",
  "action.resetSetup": "Reset setup",
  "action.resetFromCurrent": "Reset from current position",
  "action.share": "Share game",
  "action.shareTitle": "Copy a link carrying this game (start position + move history); the recipient can continue or undo",
  "action.shareSetup": "Share position",
  "action.shareSetupTitle": "Copy a link carrying this setup — the game starts on open",
  "review.idle": "Reviewing does not change the game",
  "review.active": "Reviewing move {ply}/{total}",
  // control panel
  "panel.configLabel": "MATCH CONFIGURATION",
  "panel.setupHeading": "Settings",
  "panel.statusHeading": "Position status",
  // selection toolbar
  "select.selected": "Selected {square}",
  "select.hint": "Click another square to move; pieces swap if occupied",
  "select.cancelAria": "Cancel selection",
  "select.return": "Return to tray",
  // edit hint
  "editHint.title": "Setup tip",
  "editHint.body": "Tap a piece and a square. Drag off to remove.",
  // setup config
  "config.winnerLegend": "Which side should win?",
  "config.winnerHelp": "Stockfish controls this side and always plays the best move.",
  "config.turnLegend": "Who moves first?",
  "config.turnWhite": "White first",
  "config.turnBlack": "Black first",
  "config.timeLegend": "AI thinking time",
  "config.timeValue": "{seconds} s",
  "config.timeFast": "Fast",
  "config.timeDeep": "Deep",
  // validation box
  "validate.notReady": "Position not ready",
  "validate.ready": "Position is ready",
  "validate.ok": "Basic legality checks passed",
  // validatePosition keys
  "validate.oneKing": "Each side must have exactly one king",
  "validate.kingsAdjacent": "The two kings cannot be adjacent",
  "validate.pawnRank": "Pawns cannot be placed on the first or eighth rank",
  "validate.bothInCheck": "Both kings cannot be in check at once",
  "validate.wrongSideCheck": "The side not to move cannot already be in check",
  "validate.invalid": "This arrangement is not a legal position",
  // start button
  "start.label": "Start analysis",
  "start.white": "White",
  "start.black": "Black",
  "action.backToBoard": "Back to board",
  // play status
  "eval.label": "ENGINE EVALUATION",
  "eval.note": "White’s perspective · latest AI search",
  "side.aiControl": "AI controls",
  "side.youSimulate": "You simulate",
  "moves.heading": "Move list",
  "moves.count": "{count} moves",
  "moves.empty": "No moves yet",
  // footer
  "footer.note": "For custom endgame study and local analysis only",
  "footer.engine": "Stockfish 17.1 · GPLv3 · Cannot guarantee reversing lost positions",
  // dynamic messages
  "msg.loadedStandard": "Start now or adjust the opening.",
  "msg.loadedStandardFull": "Standard opening · White to move",
  "msg.simulateTurn": "Move manually or let AI play for {side}",
  "msg.engineIllegal": "The engine returned an illegal move",
  "msg.pawnRankPlace": "Pawns cannot be placed on the first or eighth rank",
  "msg.pawnRankMove": "Pawns cannot move to the first or eighth rank",
  "msg.pieceUsedUp": "All {color} {name}s have been used",
  "msg.piecePlaced": "{color} {name} placed on {square} — keep selecting",
  "msg.swapped": "Swapped pieces between {from} and {to}",
  "msg.moved": "Moved piece from {from} to {to}",
  "msg.selectedSquare": "{square} · {color} {name}. Tap to move or drag off to remove.",
  "msg.reviewingBlocked": "Reviewing move {ply}/{total} — use “Next” to return to the current position",
  "msg.illegalMove": "That's not a legal move; pawns can't move backward",
  "msg.evalWaitingReeval": "Evaluation updates on the next AI move",
  "msg.moveValid": "Move played — waiting for your next action",
  "msg.moveValidateFail": "Move validation failed — please reselect",
  "msg.evalWaiting": "Waiting for evaluation",
  "msg.positionLocked": "Position ready — play manually or click AI move",
  "msg.pleaseSimulate": "Please simulate {side}'s move first",
  "msg.initFailed": "Position init failed — please check the setup",
  "msg.cleared": "Board cleared — set up a new endgame",
  "msg.restoredSetup": "Restored the starting setup — adjust freely",
  "msg.backToSetup": "Returned to setup mode",
  "msg.shareCopied": "Share link copied — paste it to let someone continue or undo",
  "msg.shareCopyFail": "Copy failed — copy the share link below",
  "msg.sharedInvalid": "Invalid share link — default setup loaded",
  "msg.setCurrentStart": "Current position set as the new start — keep editing",
  "msg.nothingToUndo": "No moves to undo yet",
  "msg.undone": "Last move undone — play manually or ask AI again",
  "msg.alreadyLatest": "Already at the latest move",
  "msg.redoFail": "Couldn't redo — please move again",
  "msg.redoneAi": "Redone — AI will respond again",
  "msg.redoneTurn": "One move restored — waiting for your next action",
  "msg.reviewStart": "Already at the game's starting position",
  "msg.reviewAtStart": "Reviewing the start · {total} moves total",
  "msg.reviewPly": "Reviewing move {ply}/{total} · {move}",
  "msg.atLatest": "Already at the latest position",
  "msg.backToCurrent": "Back to current position · last move {move}",
  "msg.backToCurrentPlain": "Back to current position",
  "msg.cancelSelectContinue": "Selection cancelled — keep setting up",
  "msg.returnedToTray": "{color} {name} returned to tray",
  "msg.engineLoadFail": "Engine failed to load — please refresh",
  "msg.engineLoadFailStockfish": "Stockfish failed to load — please refresh",
  "msg.aiCalculating": "{side} AI is calculating the best move…",
  // colors & pieces
  "color.white": "White",
  "color.black": "Black",
  "piece.k": "King",
  "piece.q": "Queen",
  "piece.r": "Rook",
  "piece.b": "Bishop",
  "piece.n": "Knight",
  "piece.p": "Pawn",
  // sides
  "side.white": "White",
  "side.black": "Black",
  // move label & endings
  "moveLabel": "{side} · {san}",
  "ending.checkmate": "{winner} wins by checkmate",
  "ending.stalemate": "Stalemate",
  "ending.threefold": "Draw by threefold repetition",
  "ending.insufficient": "Draw by insufficient material",
  "ending.fifty": "Draw by the fifty-move rule",
  "ending.draw": "Draw",
  "ending.over": "Game over",
  // chance source
  "chance.moveCount": "#{count}",
  "chance.result": "Game result",
  "chance.engine": "Stockfish",
  "chance.material": "Material",
  // evaluation
  "eval.waiting": "Waiting for position",
  "eval.mateWin": "White can force mate · M{n}",
  "eval.mateLoss": "White will get mated · M{n}",
  "eval.bigAdv": "White clearly ahead · +{n}",
  "eval.slightAdv": "White slightly better · +{n}",
  "eval.bigDis": "White clearly worse · {n}",
  "eval.slightDis": "White slightly worse · {n}",
  "eval.equal": "Roughly equal · {sign}{n}",
  // donate
  "donate.entry": "☕ Buy me a coffee",
  "donate.title": "Buy me a coffee ☕",
  "donate.subtitle": "If this little tool helped you, you can buy the author a coffee.",
  "donate.channelGroup": "Payment method",
  "donate.alipay": "Alipay",
  "donate.wechat": "WeChat Pay",
  "donate.scanAlipay": "Scan with Alipay",
  "donate.scanWechat": "Scan with WeChat",
  "donate.fallbackHint": "Didn't open automatically? Scan the QR code instead.",
  "donate.close": "Close",
  "donate.qrAria": "{channel} QR code",
  // ai coach
  "coach.entry": "🧠 AI Coach",
  "coach.openAria": "Open AI coach",
  "coach.title": "AI Coach",
  "coach.subtitle": "Ask the AI why a move was played",
  "coach.close": "Close",
  "coach.messagesAria": "AI coach conversation",
  "coach.inputAria": "Ask the AI coach",
  "coach.placeholder": "Ask why a move was played…",
  "coach.send": "Send",
  "coach.clear": "Clear conversation",
  "coach.thinking": "Thinking…",
  "coach.thinkSeconds": "Thought for {seconds}s",
  "coach.unconfiguredTitle": "AI is not configured yet",
  "coach.unconfiguredCopy":
    "Fill in your own OpenAI-compatible service (Base URL, API key, model) and the AI will explain the game using the live position.",
  "coach.unconfiguredCta": "Open settings",
  "coach.noMoves": "Once the game starts, you can ask the AI here.",
  "coach.quickAria": "Quick questions",
  "coach.quick.explain": "Explain the last move",
  "coach.quick.evaluate": "Evaluate the position",
  "coach.quick.suggest": "What should I play?",
  "coach.quick.explainQ": "Why was {san} played? What is its purpose and impact?",
  "coach.quick.evaluateQ": "Evaluate the current position: strengths, weaknesses and plans for both sides.",
  "coach.quick.suggestQ": "It's my move. What should I play? Give your top choice and why.",
  "coach.briefTag": "♟ Auto brief",
  "coach.settings.title": "AI service settings",
  "coach.settings.baseUrl": "Base URL",
  "coach.settings.baseUrlHint":
    "An OpenAI Chat Completions compatible endpoint (with version), e.g. https://open.bigmodel.cn/api/coding/paas/v4 (Zhipu Coding Plan) or https://api.deepseek.com/v1",
  "coach.settings.apiKey": "API key",
  "coach.settings.apiKeyHint":
    "Stored only in this browser (localStorage); requests go directly to your provider, never through this site's server.",
  "coach.settings.model": "Model",
  "coach.settings.reasoning": "AI reasoning effort",
  "coach.settings.reasoningDefault": "Model default",
  "coach.settings.reasoningOff": "Thinking off",
  "coach.settings.reasoningLow": "Low \u00b7 low",
  "coach.settings.reasoningHigh": "High \u00b7 high",
  "coach.settings.reasoningMax": "Maximum \u00b7 max",
  "coach.settings.reasoningRequired": "GLM-5.3 requires thinking. Thinking off uses low instead; select Low for less waiting.",
  "coach.settings.reasoningHint": "Turning thinking off can reduce latency. Higher effort usually takes longer. Model/provider support is required; use Model default if unsupported.",
  "coach.settings.autoBrief": "Auto-brief after every move",
  "coach.settings.autoBriefHint":
    "When on, every move by you or the engine triggers a 1-2 sentence comment request and spends your API quota; briefs keep running in the background while the panel is closed and accumulate in the conversation.",
  "coach.settings.save": "Save settings",
  "coach.settings.test": "Test connection",
  "coach.settings.testing": "Testing…",
  "coach.test.ok": "✓ Connected — the settings work",
  "coach.error.storage": "Settings could not be written to this browser's storage (private mode?); they will be lost on reload.",
  "coach.back": "Back to conversation",
  "coach.error.network":
    "Request failed: check your network; if it works otherwise, the provider may block direct browser calls (CORS).",
  "coach.error.invalidKey": "API key is invalid or unauthorized (401/403).",
  "coach.error.badUrl": "Endpoint or model not found (404): check the Base URL and model name.",
  "coach.error.rate": "Too many requests or quota exhausted (429).",
  "coach.error.server": "Provider is temporarily unavailable; try again later.",
  "coach.error.responseApi":
    "This endpoint speaks the OpenAI Response protocol, not Chat Completions — use a compatible base URL (for Zhipu: https://open.bigmodel.cn/api/coding/paas/v4).",
  "coach.error.badResponse": "The provider returned an unreadable response.",
  "coach.error.thinkingOnly":
    "The model spent its entire output budget on thinking and returned no answer — even after an automatic retry with a larger budget. Please try again, or switch to a faster model in settings.",
  // Mobile: collapsed config summary bar shown once the simulation starts
  "summary.wins": "{side} wins",
  "summary.whiteFirst": "White first",
  "summary.blackFirst": "Black first",
  "summary.time": "AI {seconds}s/move",
  "summary.standardLayout": "Standard setup",
  "summary.customLayout": "Custom setup",
  "summary.reconfig": "Reconfigure",
  "summary.reconfigAria": "Open configuration menu",
  // Mobile: board height slider
  "resize.label": "Board size",
  "resize.auto": "Auto",
  "resize.aria": "Drag to adjust board height",
  // Mobile: docked AI coach chat pane
  "coach.collapse": "Collapse",
  "coach.collapseAria": "Collapse AI coach panel",
  // piece tray
  "tray.releaseRemove": "Release to remove",
  "tray.returnAria": "Return the selected {color} {name} to the tray",
  "tray.notHereAria": "This is the {side} tray; the selected piece can't go here",
  "tray.whiteName": "White piece tray",
  "tray.blackName": "Black piece tray",
  "tray.returnHint": "Click here to return the selected piece",
  "tray.otherSide": "Selected piece belongs to the other side",
  "tray.tapDrag": "Tap or drag",
  "tray.cancelled": "Selection cancelled",
  "tray.picked": "Picked up {color} {name} — click the board to place",
  "tray.pieceRemainingAria": "{color} {name}, {remaining} left",
  // position dashboard
  "dash.aria": "Material and win chances for both sides",
  "dash.heading": "Win chances",
  "dash.materialDetails": "View material on both sides",
  "autoReply.label": "AI replies",
  "autoReply.side": "I play",
  "autoReply.hint": "AI plays the opposite side. Undo or review pauses replies until play resumes.",
  "dash.materialDelta": "Material delta {value}",
  "dash.sidePiecesAria": "{side}'s current pieces",
  "dash.noPieces": "No pieces",
  "dash.chanceLabel": "Win chance",
  "dash.chanceAria": "White win chance {w}%, Black {b}%",
  "dash.note":
    "Estimates use engine scores or material balance. A draw is shown as 50% each.",
  // chess board
  "board.aria": "Chess board",
  "board.squarePiece": "{square} {color} {name}",
  "board.squareEmpty": "{square} empty",
  // language toggle
  "lang.toggleAria": "Switch language",
};

const dictionaries: Record<Locale, Record<string, string>> = { zh, en };

export function translate(
  locale: Locale,
  key: string,
  params?: Record<string, string | number>,
): string {
  const dict = dictionaries[locale] ?? dictionaries.zh;
  let value = dict[key] ?? dictionaries.zh[key] ?? key;
  if (params) {
    for (const [name, raw] of Object.entries(params)) {
      value = value.replaceAll(`{${name}}`, String(raw));
    }
  }
  return value;
}

export function detectLocale(): Locale {
  if (typeof window === "undefined") return "zh";
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === "zh" || saved === "en") return saved;
  } catch {
    // localStorage may be unavailable (private mode); fall through to browser language
  }
  const lang = (window.navigator.language ?? "zh").toLowerCase();
  return lang.startsWith("zh") ? "zh" : "en";
}

type I18nValue = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: TranslateFn;
};

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  // SSR and the first client render use the same default (zh) to avoid
  // hydration mismatches; detection runs after mount.
  const [locale, setLocaleState] = useState<Locale>("zh");

  useEffect(() => {
    setLocaleState(detectLocale());
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.lang = locale === "zh" ? "zh-CN" : "en";
    document.title = translate(locale, "meta.title");
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore write failures (private mode etc.)
    }
  }, []);

  const t = useCallback(
    (key: string, params?: Record<string, string | number>) =>
      translate(locale, key, params),
    [locale],
  );

  const value = useMemo<I18nValue>(
    () => ({ locale, setLocale, t }),
    [locale, setLocale, t],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used within an I18nProvider");
  return ctx;
}

// --- key helpers (keep call sites terse) ---
export const sideKey = (color: "w" | "b") =>
  color === "w" ? "side.white" : "side.black";
export const colorKey = (color: "w" | "b") =>
  color === "w" ? "color.white" : "color.black";
export const pieceKey = (type: string) => `piece.${type}`;
