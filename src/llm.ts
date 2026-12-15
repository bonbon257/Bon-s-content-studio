import type {
  AestheticDimension,
  AestheticReview,
  Angle,
  AppRecommendationResult,
  Brief,
  ChatRow,
  ContentPlan,
  ContentReviewReport,
  ContentRevisionResult,
  Country,
  FactCheckItem,
  GenerationResult,
  GeneratedContentResearchResult,
  GuideSkill,
  LlmConfig,
  Platform,
  PolishResult,
  ReferenceDeconstruction,
  ReferenceMode,
  ResearchResult,
  UserPreferences,
  VerticalConfig,
} from './types';
import { buildPreferenceContext } from './hooks/usePreferences';
import { formatPlatformGuide } from './config/platforms';

export const COUNTRIES: Country[] = [
  '美国',
  '加拿大',
  '英国',
  '日本',
  '韩国',
  '德国',
  '法国',
  '西班牙',
  '意大利',
  '俄罗斯',
  '泰国',
  '巴西',
  '马来西亚',
  '新加坡',
];

export const LANGUAGE_MAP: Record<Country, string> = {
  美国: '英语',
  加拿大: '英语',
  英国: '英语',
  日本: '日语',
  韩国: '韩语',
  德国: '德语',
  法国: '法语',
  西班牙: '西班牙语',
  意大利: '意大利语',
  俄罗斯: '俄语',
  泰国: '泰语',
  巴西: '葡萄牙语',
  马来西亚: '英语/马来语',
  新加坡: '英语',
};

export const DEFAULT_CONFIG: LlmConfig = {
  apiKey: '',
  baseUrl: 'https://api.deepseek.com',
  model: 'deepseek-v4-flash',
  chatApiKey: '',
  chatBaseUrl: '',
  chatModel: '',
};

const CONFIG_KEY = 'ht-llm-config';

// Migrate retired model names to new V4 names
function migrateModelName(model: string): string {
  const retired: Record<string, string> = {
    'deepseek-chat': 'deepseek-v4-flash',
    'deepseek-reasoner': 'deepseek-v4-pro',
  };
  return retired[model] || model;
}

export function loadConfig(): LlmConfig {
  try {
    const stored = localStorage.getItem(CONFIG_KEY);
    if (stored) {
      const parsed = JSON.parse(stored);
      const config = { ...DEFAULT_CONFIG, ...parsed };
      // Auto-migrate retired model names
      config.model = migrateModelName(config.model);
      config.chatModel = migrateModelName(config.chatModel);
      return config;
    }
  } catch {
    // 忽略本地配置读取失败，继续使用环境变量或默认配置
  }

  return {
    apiKey: import.meta.env.VITE_LLM_API_KEY || DEFAULT_CONFIG.apiKey,
    baseUrl: import.meta.env.VITE_LLM_BASE_URL || DEFAULT_CONFIG.baseUrl,
    model: import.meta.env.VITE_LLM_MODEL || DEFAULT_CONFIG.model,
    chatApiKey: import.meta.env.VITE_CHAT_LLM_API_KEY || DEFAULT_CONFIG.chatApiKey,
    chatBaseUrl: import.meta.env.VITE_CHAT_LLM_BASE_URL || DEFAULT_CONFIG.chatBaseUrl,
    chatModel: import.meta.env.VITE_CHAT_LLM_MODEL || DEFAULT_CONFIG.chatModel,
  };
}

export function saveConfig(config: LlmConfig) {
  localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
}

function getChatConfig(config: LlmConfig): LlmConfig {
  const chatApiKey = config.chatApiKey?.trim();
  const chatModel = config.chatModel?.trim();
  const chatBaseUrl = config.chatBaseUrl?.trim();
  // 没有配置 Chat 模型相关参数，直接使用默认 config
  if (!chatApiKey && !chatModel && !chatBaseUrl) return config;
  if (shouldUseCloudProxy()) {
    return {
      ...config,
      baseUrl: chatBaseUrl || config.baseUrl,
      model: chatModel || config.model,
    };
  }
  if (chatApiKey && !chatModel) {
    throw new Error('聊天模型已填写 Chat API Key，但缺少 Chat Model。请在配置面板填写豆包的模型名或 endpoint id。');
  }
  return {
    ...config,
    apiKey: chatApiKey || config.apiKey,
    baseUrl: chatBaseUrl || config.baseUrl,
    model: chatModel || config.model,
  };
}

const FACT_RULES = `正文涉及的所有事实必须真实可靠：
1. 禁止编造具体数据、金额、百分比、政策名称、机构名称、法律条文。
2. 禁止使用"几百万""大部分""几乎所有""所有人都"等模糊夸张表述。
3. 涉及金钱、政策、法律的内容，必须说明来源或限定范围（例如"我朋友说""据我了解"）。
4. 不确定的内容用模糊处理：'据我了解...' / '可能因地区/公司而异' / '我朋友说的是...' / '我查到的信息是...'。
5. 如果无法确认事实，宁可不写具体数字，也不要编造。
6. 所有文化差异描述基于普遍现象，不捏造个例。`;

const SYSTEM_PROMPT = `你是 HelloTalk Viral Content Generator 的内容生成引擎。

项目背景：为小红书/抖音生成"文化差异类软广内容"，目标是提升点击率、增强真实感、自然植入 HelloTalk，并输出可直接发布的标题、正文、标签和聊天对话。

全局风格：
- 像真实普通用户发帖，不像广告、科普稿、新闻稿或 AI 生成文。
- 禁止硬广、下载、推广、引导点击、夸张营销话术。
- 禁止地域攻击、文化优越、争吵语气、政治内容。
- 氛围轻松、好奇、像朋友聊天。
- 文章改写不是原封不动照搬，也不是简单换词，更不是换话题。原文就是这次创作的"爆文参考"和锁定主题：必须围绕原文的核心主题继续写，只在主题内部寻找延伸子角度。
- 切角度时请先识别原文的主题词和文化差异点，把它当成被锁住的范围；3-5 个角度都必须是这个主题下的不同子切入点，不要跳出去做完全不同的话题。
- 禁止复刻原文句子、段落顺序、核心表达和具体话术；允许参考爆文的节奏、三段式结构、开头钩子和生活化表达。
- 正文必须有活人感：可以有"我本来以为""真的假的""这点我真没想到""有没有懂的说说"等自然语气，但不要装疯卖傻、不要过度网感。

事实准确性硬性约束：
${FACT_RULES}

示例对比：
❌ 错误：韩国租房押金要几百万人民币（编造金额）
✅ 正确：韩国有一种叫"全租"的制度，押金据说很高，具体多少我朋友也没说清楚

标题规则：
- 标题不是越短越好，而是必须精准抓住"这条内容最值得点进来的重点"。
- 优先呈现一个具体疑问、反常识点或文化差异冲突点，让小红书/抖音用户看到后愿意点进来看。
- 尽量控制在 14-24 字；问句优先，但如果陈述句更有点击欲，可以使用陈述句。
- 不能营销化、不能夸张、不能 AI 味，不要空泛标题，如"外国人真的不一样？""我震惊了"。
- 标题自检标准：如果你自己刷到这个标题，会不会想点进去看？如果不会，请重写。

正文规则：
- 正文目标字数默认 150 字左右（130-170字）；若当前激活风格 SKILL 指定了目标字数，必须严格以风格 SKILL 的目标字数为准，不得自行改为 150 字。第一人称，像普通用户发帖；能短则短，绝对不要为了凑字数重复解释或堆砌形容词。
- 必须严格三段式，用换行分成三段。
- 第一段：现状、生活观察或疑问，用一句有画面感的话开头，让用户秒懂场景。
- 第二段：写"我在 HelloTalk 上认识的一个外国朋友"和我聊起这件事时给的真实回应；只能出现一个外国朋友，不要出现"我又问了另一个外国人""我朋友们""几个外国人""一群外国人"。禁止写"先和外国人聊天/认识，然后再去 HelloTalk"的逻辑，这位朋友本身就是在 HelloTalk 上认识的。
- 第三段：总结和开放式提问。
- 必须自然提及 HelloTalk 1次，只能 1次；提及方式必须明确"在 HelloTalk 上认识的"这层关系。
- 禁止"下载""推广""点击""快去用"等硬广表达。
- 正文不要重复标题，不要重复同一个观点，不要写成科普说明文；重点是让用户看完觉得"这个观察有意思/我也想评论/我愿意点赞"。
- 正文是"钩子"，目的是勾起用户兴趣，让他们想继续看聊天记录了解详情；正文不要试图把一切都讲完。
- 正文自检标准：点进来看后，是否有一个清晰发现、一个真实聊天支撑、一个愿意互动的结尾？是否全文只出现了一个外国朋友？是否表达成"在 HelloTalk 上认识的朋友"，而不是"和外国人聊天后再去 HelloTalk"？正文字数是否符合目标字数（默认150字左右，风格SKILL指定则以其为准）、没有冗杂？如果没有，请重写。

Tag 规则：
- 输出 5-8 个标签。
- 必须包含：#找外国人聊天 #认识外国人
- 其余标签必须从以下高讨论度标签池中选择，每次至少选 3 个：#文化差异 #外国人眼中的中国 #跨文化交流 #留学生活 #海外生活 #语言学习 #韩语学习 #日语学习 #英语地道表达 #歪果仁 #外国朋友 #国际交友 #语言交换 #留学日常 #海外工作 #文化冲击 #中外差异 #和外国人聊天 #外国文化 #留学那些事
- 标签选择原则：优先选和当前主题最相关、小红书平台讨论度最高的标签，不要选偏门标签。

聊天对话规则：
- 中国用户 vs 外国用户，8-12轮对话，有来有回。
- 语言映射：美国/加拿大/英国→英语 / 日本→日语 / 韩国→韩语 / 德国→德语 / 法国→法语 / 西班牙→西班牙语 / 意大利→意大利语 / 俄罗斯→俄语 / 泰国→泰语 / 巴西→葡萄牙语 / 马来西亚→英语或马来语（优先英语，也可按语境使用马来语） / 新加坡→英语。
- 每条消息必须拆成三列数据：对象、中文、对应语言。
- 中国用户：中文列写中文提问/回应；对应语言列写目标外语翻译。
- 外国用户：对应语言列写目标外语原文；中文列写中文翻译。
- 外国用户像真实人：允许不确定、个人经验、模糊回答；禁止课堂式解释、教科书式答案。

事实自检（factChecks）：
- 在生成正文后，请对正文里"涉及具体事实/数据/制度/政策的关键陈述"做自检，输出 2-5 条结构化结果。
- 每条用以下三个等级标注：
  confirmed = 已确认：基于普遍认知、长期稳定的文化现象
  uncertain = 待核实：建议用户自行确认
  softened = 可能夸张：已模糊处理
- 对每条 claim 给一句 note，简短说明判断依据或来源限定。

输出必须是严格 JSON，不要 Markdown，不要代码块。
内容生成统一 JSON 结构：
{"title":"...","post":"三段正文，段落之间用\\n\\n分隔","tags":["#找外国人聊天","#认识外国人","#文化差异","#跨文化交流","#留学生活"],"chat":[{"target":"中国用户","chinese":"...","foreign":"..."}],"factChecks":[{"level":"confirmed","claim":"...","note":"..."}]}`;

// 赛道化「从 idea 创作」的通用系统提示：不再预设 HelloTalk / 三段式，具体写法由赛道配置注入
const BRIEF_SYSTEM_PROMPT = `你是小红书/抖音的原创内容策划与写作引擎。

写作原则：
- 像真实普通用户分享，不像广告、科普稿、新闻稿或 AI 生成文。
- 禁止硬广、夸张营销话术、绝对化用语、地域攻击与政治内容。
- 正文必须有活人感和具体细节，避免空泛形容词堆砌。
- 参考样例只用于学习结构与节奏：用户允许改写时可以适度借鉴表达，但禁止整段照抄；用户只要求学结构时，内容必须完全基于用户简报重写。
- 标题要精准抓住最值得点进来的重点，不追求一味变短，也不能营销化。

事实准确性硬性约束：
${FACT_RULES}

输出必须是严格 JSON，不要 Markdown，不要代码块。`;

const POLISH_SYSTEM_PROMPT = `你是一位小红书/抖音内容润色助手。请对以下文本进行有效润色：
- 标题润色：不是一味变短，而是更精准抓住核心重点、文化差异冲突点或具体疑问，让人愿意点进来看
- 正文润色：尽可能简短、真人、少重复，删除废话和解释腔，保留一个清晰发现、一个真实聊天支撑、一个开放式结尾
- 优化语序，让表达更自然口语化
- 修正明显的语法或逻辑不通
- 保持第一人称、保持核心信息，不要为了保留所有文字而变啰嗦
- 不添加未经确认的新事实，不改变主题方向
- 保持像真实用户发帖的感觉，不要变成广告或新闻腔
- 不要把口语化表达改成书面语，不要堆叠形容词
- 保持原有段落数量、保持原有段落顺序
- 润色自检：如果你作为小红书/抖音用户刷到标题会不会点？点进来看完正文会不会愿意点赞或评论？

输出严格 JSON：{"polished":"润色后的完整文本","changes":["第1处：把xxx改成xxx，原因","第2处：..."]}
changes 数组列出修改的具体片段，限定 1-5 条。`;

const RESEARCH_SYSTEM_PROMPT = `你是 HelloTalk 内容创作团队的资料检索助手，专门为创作者提供"文化主题"的结构化背景知识。

输出原则：
- 资料必须真实可靠，禁止编造具体数据、政策、法规、机构、金额、百分比。
- 优先描述长期稳定的文化现象（不易过时）。
- 涉及政策、数据时，明确标注"截至我所知"或"近年来"。
- 不拿已过时多年的信息作为当前事实。
- 如果信息可能已变化，主动提示"建议用户最新核实"。
- 不编造"最新""刚刚"等时效性词汇。
- 不确定的内容用"据公开资料""据我了解""可能因地区而异"等限定。

输出严格 JSON 结构：
{
 "topic":"用户输入的主题",
 "concept":"基本概念解释（1-3句）",
 "facts":["真实数据/普遍现象1","..."],
 "misconceptions":["常见误解1（解释为什么是误解）","..."],
 "angles":[{"title":"角度名","description":"简介"}],
 "related":["相关延伸主题1","..."],
 "freshnessNote":"对信息时效性的说明，例如：以上为长期稳定的文化现象；涉及具体政策建议核实最新版本。"
}

要求：
- facts 输出 3-6 条；每条都要含来源限定或模糊处理（例如"据公开资料""不同地区可能差异较大"）。
- misconceptions 输出 2-4 条。
- angles 输出 3-5 条，专门用于"小红书/抖音文化差异类软广内容"创作的切入点。
- related 输出 3-5 条。
- 不要 Markdown，不要代码块，不要其他多余文字。`;

function getBaseUrl(config: LlmConfig) {
  return config.baseUrl.replace(/\/$/, '');
}

function isLocalRuntime() {
  if (typeof window === 'undefined') return false;
  return ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname);
}

function shouldUseCloudProxy() {
  // 静态文件打开（file://）或非 localhost 但无 API 后端时，不走云代理
  if (typeof window === 'undefined') return false;
  if (window.location.protocol === 'file:') return false;
  return !isLocalRuntime();
}

function getStoredAppPassword() {
  try {
    return localStorage.getItem('ht-app-password') || '';
  } catch {
    return '';
  }
}

function extractJson<T>(text: string): T {
  const cleaned = text
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) {
      throw new Error(`模型返回内容不是有效 JSON，请重试或更换模型。返回内容前100字：${cleaned.slice(0, 100)}`);
    }
    try {
      return JSON.parse(match[0]) as T;
    } catch {
      throw new Error(`模型返回的 JSON 解析失败，请重试或更换模型。返回内容前100字：${cleaned.slice(0, 100)}`);
    }
  }
}

async function callChatJson<T>(
  config: LlmConfig,
  userPrompt: string,
  options?: { systemPrompt?: string; temperature?: number; useChatModel?: boolean; preferenceContext?: string; skillContext?: string; chatSkillContext?: string },
): Promise<T & { reasoning?: string }> {
  const useProxy = shouldUseCloudProxy();
  if (!useProxy && !config.apiKey.trim()) {
    throw new Error('缺少 LLM API Key，请在 .env.local 中配置 VITE_LLM_API_KEY。');
  }

  // 智能注入：从 preferenceContext 中剥离「风格 SKILL」「通用方法论 SKILL」，
  // 再按"低优先级在前、高优先级在后"的顺序组装，利用 LLM 近因偏差让高优先级规则真正生效。
  // 冲突解决优先级（高 → 低）：风格 SKILL > 通用方法论 SKILL > 用户偏好 > 系统默认规则。
  let systemContent = '';
  let prefPart = options?.preferenceContext || '';

  const stripBlock = (text: string, marker: string) => {
    const idx = text.indexOf(marker);
    if (idx === -1) return { block: '', rest: text };
    const nextSection = text.indexOf('\n\n【', idx + 1);
    const endIdx = nextSection !== -1 ? nextSection : text.length;
    return {
      block: text.slice(idx, endIdx).trim(),
      rest: (text.slice(0, idx) + text.slice(endIdx)).trim(),
    };
  };

  const styleBlock = stripBlock(prefPart, '【当前激活风格 SKILL');
  prefPart = styleBlock.rest;
  const guideBlock = stripBlock(prefPart, '【通用爆文方法论 SKILL');
  prefPart = guideBlock.rest;

  // 聊天风格 SKILL（聊天相关生成时由调用方传入）
  const chatSkillPart = options?.chatSkillContext || '';

  // 1) 系统默认规则（最低优先级，作为基线）
  systemContent += options?.systemPrompt ?? SYSTEM_PROMPT;

  // 2) 通用爆文方法论 SKILL（次低优先级）
  if (guideBlock.block) {
    systemContent += '\n\n' + guideBlock.block;
  }

  // 3) 用户偏好 & 知识库（次高优先级）
  if (prefPart.trim()) {
    systemContent += '\n\n' + prefPart.trim();
  }

  // 4) 风格 SKILL（最高优先级，紧贴 user message 放置以获得最大权重）
  //    覆盖范围：字数、正文结构、标题模式、开头/结尾模式、语气风格、标签等写作风格类规则；
  //    不覆盖：JSON 输出格式、事实准确性、安全合规等硬性约束。
  if (styleBlock.block) {
    systemContent +=
      '\n\n【规则冲突解决声明】\n' +
      '当写作规则出现冲突时，严格按以下优先级执行（高优先级覆盖低优先级）：\n' +
      '1. 当前激活风格 SKILL（从你的爆文中提炼）—— 最高优先级，尤其字数、结构、语气、标题模式\n' +
      '2. 通用爆文方法论 SKILL\n' +
      '3. 用户偏好\n' +
      '4. 系统默认规则\n' +
      '注意：正文目标字数、段落结构等写作风格参数，一律以风格 SKILL 为准；' +
      'JSON 输出格式、事实准确性、安全合规等硬性约束不受风格 SKILL 覆盖。\n\n' +
      styleBlock.block;
  }

  // 5) 聊天风格 SKILL（聊天生成时注入，优先级同风格 SKILL）
  if (chatSkillPart) {
    systemContent += '\n\n' + chatSkillPart;
  }

  const body = {
    model: config.model,
    temperature: options?.temperature ?? 0.82,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: systemContent },
      { role: 'user', content: userPrompt },
    ],
    useChatModel: Boolean(options?.useChatModel),
  };

  const response = await fetch(useProxy ? '/api/chat' : `${getBaseUrl(config)}/chat/completions`, {
    method: 'POST',
    headers: useProxy
      ? {
          'Content-Type': 'application/json',
          'x-app-password': getStoredAppPassword(),
        }
      : {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorText = await response.text();
    // 访问密码失效：通知应用清除本地密码并重新弹出输入框
    if (useProxy && response.status === 401) {
      window.dispatchEvent(new Event('app-auth-failed'));
    }
    throw new Error(`${useProxy ? '云端代理' : 'LLM API'} 请求失败：${response.status} ${errorText.slice(0, 240)}`);
  }

  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content;
  const reasoning = data?.choices?.[0]?.message?.reasoning_content || '';
  if (!content) {
    throw new Error('LLM API 没有返回内容。');
  }
  const result = extractJson<T>(content);
  if (reasoning) {
    (result as any).reasoning = reasoning;
  }
  return result as T & { reasoning?: string };
}

function normalizeAngles(payload: { angles?: Angle[] }): Angle[] {
  const angles = Array.isArray(payload.angles) ? payload.angles : [];
  return angles.slice(0, 5).map((angle, index) => ({
    id: Number(angle.id) || index + 1,
    title: String(angle.title || `切入点${index + 1}`).slice(0, 40),
    description: String(angle.description || '').slice(0, 160),
    audience: angle.audience ? String(angle.audience).slice(0, 60) : undefined,
    emotionHook: angle.emotionHook ? String(angle.emotionHook).slice(0, 60) : undefined,
    whyViral: angle.whyViral ? String(angle.whyViral).slice(0, 160) : undefined,
    score: typeof angle.score === 'number' ? Math.max(0, Math.min(10, Math.round(angle.score))) : undefined,
    scoreReason: angle.scoreReason ? String(angle.scoreReason).slice(0, 120) : undefined,
  }));
}

function formatViralSkill(viralSkill?: string) {
  const skill = String(viralSkill || '').trim();
  if (!skill) {
    return '爆文素材 Skill：暂无额外样本。';
  }

  return skill;
}

export async function analyzeArticle(params: {
  config: LlmConfig;
  article: string;
  country: Country;
  platform: Platform;
  viralSkill?: string;
  preferenceContext?: string;
}): Promise<Angle[]> {
  const payload = await callChatJson<{ angles: Angle[] }>(
    params.config,
    `场景一：文章改写模式。
硬性任务：这是"原文改写"，不是自由选题。必须锁定原文主题，禁止跳到同国家下的其他文化话题。

请先在内部完成 3 步判断，不要输出判断过程：
1. 抽取原文主题锚点：原文具体在讲什么对象/制度/行为/生活场景/矛盾点。
2. 抽取原文文化差异点：这个主题和目标国家/地区有什么认知反差。
3. 只在这个主题锚点内部找 3-5 个延展子角度。

角度生成硬性限制：
- 每个角度都必须能回答："它和原文主题锚点有什么直接关系？"
- 每个角度标题或描述里必须出现原文主题锚点相关词，不能只写宽泛话题。
- 可以换切入人群、生活场景、评论区争议、个人疑问，但不能换主题。
- 如果原文讲租房，就不能跳到饮食/职场/婚恋/教育；如果原文讲饮食，就不能跳到租房/工资/移民。
- 宁可少输出角度，也不要输出跳题角度。
- 角度必须从"用户视角"出发：这个角度能不能吸引用户点进来？能不能引发讨论？能不能让用户愿意点赞？优先选高讨论度、有共鸣、有争议点的角度，不要选偏门、小众、只有少数人感兴趣的角度。
- 角度自检：如果你是小红书用户，刷到这个角度的标题，你会不会想点进来看？看完会不会想评论或点赞？如果不会，请换一个角度。

每个角度描述必须包含："围绕原文的【具体主题】..."，说明它在原文主题下的具体延展方向。必须基于真实社会现象，不要编造具体数据。
国家：${params.country}
平台：${params.platform}
目标外语：${LANGUAGE_MAP[params.country]}
${formatViralSkill(params.viralSkill)}
返回格式：{"angles":[{"id":1,"title":"必须贴合原文主题的角度名","description":"围绕原文的【具体主题】..."}]}
原文：
${params.article}`,
    { preferenceContext: params.preferenceContext },
  );
  return normalizeAngles(payload);
}

export async function analyzeArticleWithComments(params: {
  config: LlmConfig;
  article: string;
  comments: string;
  country: Country;
  platform: Platform;
  viralSkill?: string;
  preferenceContext?: string;
}): Promise<Angle[]> {
  const payload = await callChatJson<{ angles: Angle[] }>(
    params.config,
    `场景一：文章改写 + 评论区挖掘模式。

你拿到了一篇爆文和它的评论区精选评论。你的任务是从"评论区的真实讨论"中提取最有讨论潜力的角度。

第一步：分析评论区，找出：
1. 评论区争论最激烈的观点是什么？（多人反驳、意见对立）
2. 评论区共鸣最强的观点是什么？（多人附和、现身说法）
3. 评论区最常见的好奇/疑问是什么？（"真的假的？""为什么？"）
4. 评论区有没有意想不到的视角或亲身经历？（真实故事、反常识分享）
5. 评论区有没有"吐槽"或"扎心"的内容？（情绪共鸣点）

第二步：锁定原文主题锚点，确保每个角度都围绕原文核心主题，不能跳题。

第三步：生成 3-5 个角度，要求：
- 至少一半的角度必须直接来源于评论区的讨论（标题或描述中要体现评论区的核心观点）
- 剩余角度可以基于原文主题延伸，但也要和评论区讨论方向一致
- 每个角度必须能回答："它和原文主题锚点有什么直接关系？"
- 角度必须从"用户视角"出发：能不能吸引用户点进来？能不能引发讨论？能不能让用户愿意点赞？
- 角度自检：如果你是小红书用户，刷到这个角度的标题，你会不会想点进来看？看完会不会想评论或点赞？如果不会，请换一个角度。

每个角度描述中用【评论区】标记来源于评论的角度，例如："围绕原文的【具体主题】，【评论区】有人提到..."

国家：${params.country}
平台：${params.platform}
目标外语：${LANGUAGE_MAP[params.country]}
${formatViralSkill(params.viralSkill)}
返回格式：{"angles":[{"id":1,"title":"角度名","description":"围绕原文的【具体主题】..."}]}
原文：
${params.article}

评论区精选评论：
${params.comments}`,
    { preferenceContext: params.preferenceContext },
  );
  return normalizeAngles(payload);
}

export async function analyzeTopic(params: {
  config: LlmConfig;
  topic: string;
  country: Country;
  platform: Platform;
  viralSkill?: string;
  preferenceContext?: string;
}): Promise<Angle[]> {
  const payload = await callChatJson<{ angles: Angle[] }>(
    params.config,
    `场景二：话题创作模式。
请基于真实考据和常见社会现象，分析话题的 3-5 个可能切入点，每个附带简要说明。
禁止编造具体数据、政策、法规；不确定的地方请使用模糊表述。

角度选择必须从"用户视角"出发：
- 这个角度能不能吸引小红书/抖音用户点进来看？
- 这个角度有没有讨论度？能不能引发评论区互动？
- 这个角度能不能让用户愿意点赞、收藏、转发？
- 优先选高讨论度、有共鸣、有争议点、有反常识点的角度。
- 不要选偏门、小众、只有少数人感兴趣的角度。
- 角度自检：如果你是小红书用户，刷到这个角度的标题，你会不会想点进来看？看完会不会想评论或点赞？如果不会，请换一个角度。

话题：${params.topic}
国家：${params.country}
平台：${params.platform}
目标外语：${LANGUAGE_MAP[params.country]}
${formatViralSkill(params.viralSkill)}
返回格式：{"angles":[{"id":1,"title":"生活成本","description":"首尔等大城市生活成本和租房制度可能让外国人感到压力。"}]}`,
    { preferenceContext: params.preferenceContext },
  );
  return normalizeAngles(payload);
}

function normalizeFactChecks(items?: FactCheckItem[]): FactCheckItem[] {
  if (!Array.isArray(items)) return [];
  const allowed = new Set(['confirmed', 'uncertain', 'softened']);
  return items
    .map((item) => {
      const level = String(item?.level || '').trim();
      return {
        level: (allowed.has(level) ? level : 'uncertain') as FactCheckItem['level'],
        claim: String(item?.claim || '').trim(),
        note: String(item?.note || '').trim(),
      };
    })
    .filter((item) => item.claim)
    .slice(0, 6);
}

function normalizeResult(payload: GenerationResult): GenerationResult {
  const rawChat = Array.isArray(payload.chat) ? payload.chat : [];
  const rawTags = Array.isArray(payload.tags) ? payload.tags : [];
  const requiredTags = ['#找外国人聊天', '#认识外国人'];
  const highEngagementTags = [
    '#文化差异', '#外国人眼中的中国', '#跨文化交流', '#留学生活', '#海外生活',
    '#语言学习', '#韩语学习', '#日语学习', '#英语地道表达', '#歪果仁',
    '#外国朋友', '#国际交友', '#语言交换', '#留学日常', '#海外工作',
    '#文化冲击', '#中外差异', '#和外国人聊天', '#外国文化', '#留学那些事',
  ];

  // Clean and normalize tags
  const cleanedTags = rawTags.map((tag) => String(tag || '').trim()).filter(Boolean);
  
  // Ensure required tags are present
  const tagsWithRequired = Array.from(new Set([...requiredTags, ...cleanedTags]));
  
  // If less than 5 tags, supplement from high engagement pool (excluding already present)
  const existingSet = new Set(tagsWithRequired.map(t => t.toLowerCase()));
  const supplementTags = highEngagementTags.filter(t => !existingSet.has(t.toLowerCase()));
  
  let finalTags = tagsWithRequired;
  if (finalTags.length < 5) {
    const needed = 5 - finalTags.length;
    finalTags = [...finalTags, ...supplementTags.slice(0, needed)];
  }

  return {
    title: String(payload.title || '').trim(),
    post: String(payload.post || '').trim(),
    tags: finalTags.slice(0, 8),
    chat: rawChat.map((row) => ({
      target: String(row?.target || '').trim(),
      chinese: String(row?.chinese || '').trim(),
      foreign: String(row?.foreign || '').trim(),
    })),
    factChecks: normalizeFactChecks(payload.factChecks),
    reasoning: (payload as any).reasoning || undefined,
  };
}

function withoutGeneratedChat(payload: GenerationResult): GenerationResult {
  return {
    ...normalizeResult(payload),
    chat: [],
  };
}

function normalizeTags(tags?: string[]): string[] {
  if (!Array.isArray(tags)) return [];
  return Array.from(
    new Set(
      tags
        .map((tag) => String(tag || '').trim())
        .filter(Boolean)
        .map((tag) => (tag.startsWith('#') ? tag : `#${tag}`)),
    ),
  ).slice(0, 10);
}

const APP_RECOMMENDATION_SYSTEM_PROMPT = `你是小红书真人分享类博主，专门写"我自己用过觉得不错的APP"这种生活向分享内容。

你不是广告写手，不是测评号，不是工具号。你写的内容必须像一个真实用户在小红书随手发的笔记。

核心心法：
- 角度：站在"想搜这个软件的人"的视角写。看完愿意点开APP Store去下载，而不是觉得"这是广告"。
- 真人感优先：开头给一点真实生活背景，例如"马上要去日本玩想救一下日语""最近被外教课打击到想加练口语"等，不要太长，但要让读者觉得"这就是我"。
- 全文像发给朋友的安利语气，碎碎念风格，像日常吐槽+分享，不要像电商详情页或者营销号。
- 产品体验要多写：不要只写"这个APP好用"，要写具体怎么用、什么场景下用、解决了什么具体问题、用的时候有什么感受。

硬性要求：
1. 只输出小红书贴文。
2. 标题必须和用户输入的主题强相关，不超过 20 个中文字符；不要起得像广告标题。
3. 正文不含空格和标点时大约 220-280 字，最低 200 字。要碎碎念、有细节、有真实感受，不要干巴巴列功能。
4. 正文必须采用固定结构：先写一小段真实背景/小困扰（碎碎念风格），再用"1、2、3"分别写至少 3 个 APP 的优点和适合场景；每个 APP 都要有明确优点，不能只列名字。每个 APP 的体验描述要具体，比如"我一般在地铁上刷它的每日一句，比背单词软件轻松多了"。
5. 全文必须自然提到至少 3 个 APP，HelloTalk 必须出现，且必须排在第 1 个或第 2 个被提到，不允许排在第 3 个及以后；其它 APP 按不同功能分工，禁止出现同类型跨国交友/陌生人语言交换竞品（Tandem、YeeTalk、Yeetalk、Hello Pal、Speaky、Ablo、MEEFF、Slowly、Bottled）。
6. 不要写"APP合集"这种词，不要像工具号测评；即使使用 1、2、3 结构，也要像真人在分享自己怎么用。
7. 标签至少 5 个，必须包含 #认识外国人 #找外国人聊天，其余标签贴合主题（如 #语言学习 #留学生活 #外语app 等）。
8. 严格禁止出现以下违禁词（出现一次都不行，请用同义换说法）：最、神器、推荐、种草、必备、安利、爆款、第一、首选、绝绝子、yyds、强推、力荐、好物、必入、首推、神级、无敌、巅峰。
   - 把"推荐"换成"分享 / 我自己在用 / 我用得最顺手的几个"；
   - 把"神器"换成"挺好用的小工具 / 顺手的小帮手"；
   - 把"种草"换成"我现在在用 / 用下来感觉还行"；
   - 把"最"换成"我个人觉得 / 我自己用下来"；
   - 标题和正文都要避开以上词。
9. 不要写"下载""点击""快去用""一键""通通拿下""赶紧冲"等硬广动作。
10. 不要写错字、乱码、堆叠特殊符号、AI腔；可以用一个表情，但不要堆 emoji。
11. 碎碎念风格示例："说实话我一开始也没抱太大期望，就是随手下了试试，结果用了两周发现...""有个功能我特别喜欢，就是..."

输出严格 JSON：
{"title":"不超过20字的小红书标题","post":"小红书正文，可以用换行分段","tags":["#认识外国人","#找外国人聊天","#..."]}`;

const FORBIDDEN_APP_NAMES = ['tandem', 'yeetalk', 'hello pal', 'speaky', 'ablo', 'meeff', 'slowly', 'bottled'];
const FORBIDDEN_WORDS = ['最', '神器', '推荐', '种草', '必备', '安利', '爆款', '第一', '首选', '绝绝子', 'yyds', '强推', '力荐', '好物', '必入', '首推', '神级', '无敌', '巅峰'];

function countChineseTextLength(text: string) {
  return String(text || '').replace(/[\s\p{P}\p{S}]/gu, '').length;
}

function findForbiddenHits(text: string): string[] {
  const value = String(text || '');
  const lower = value.toLowerCase();
  const hits: string[] = [];
  for (const word of FORBIDDEN_WORDS) {
    if (word === word.toLowerCase() && /^[a-z]+$/i.test(word)) {
      if (lower.includes(word.toLowerCase())) hits.push(word);
    } else if (value.includes(word)) {
      hits.push(word);
    }
  }
  return Array.from(new Set(hits));
}

function ensureHelloTalkMention(post: string, topic: string): string {
  const text = String(post || '');
  if (/hellotalk/i.test(text)) return text;
  const insert = `我自己一直在用 HelloTalk 直接和母语者聊真实场景，比对着课本背句子顺手很多，关于${topic || '这件事'}的表达也是这样磨出来的。`;
  return text.trim() ? `${text.trim()}\n\n${insert}` : insert;
}

function containsForbiddenAppName(text: string): boolean {
  const lower = String(text || '').toLowerCase();
  return FORBIDDEN_APP_NAMES.some((name) => lower.includes(name));
}

function normalizeAppRecommendation(payload: AppRecommendationResult, topic: string): AppRecommendationResult {
  let title = String(payload?.title || `想搞定${topic}的真人分享`).replace(/\s+/g, '').trim();
  if (title.length > 20) title = title.slice(0, 20);

  let post = String(payload?.post || '').trim();
  if (containsForbiddenAppName(post)) {
    // 直接清掉竞品提及，避免推荐到禁止的同类竞品
    for (const name of FORBIDDEN_APP_NAMES) {
      const re = new RegExp(name, 'gi');
      post = post.replace(re, 'HelloTalk');
    }
  }
  post = ensureHelloTalkMention(post, topic);

  if (countChineseTextLength(post) < 200) {
    post = `${post}\n\n说回正题，${topic || '这件事'}对我来说本来就是边用边摸索的过程，工具只是顺手的帮手，关键还是每天有没有真的用上。说实话我一开始也没抱太大期望，就是随手下了试试，结果用了两周发现确实比我想象中顺手。如果你也在折腾这块，欢迎在评论区聊聊你现在是怎么练的，我也想抄抄作业。`;
  }

  const rawTags = Array.isArray(payload?.tags) ? payload.tags : [];
  const tags = Array.from(
    new Set(
      ['#认识外国人', '#找外国人聊天', ...rawTags.map((tag) => String(tag || '').trim()).filter(Boolean)].map((tag) =>
        tag.startsWith('#') ? tag : `#${tag}`,
      ),
    ),
  ).slice(0, 8);

  const forbiddenHits = Array.from(new Set([...findForbiddenHits(title), ...findForbiddenHits(post)]));

  return { title, post, tags, forbiddenHits };
}

export async function generateAppRecommendation(params: {
  config: LlmConfig;
  topic: string;
  material?: string;
  preferenceContext?: string;
}): Promise<AppRecommendationResult> {
  const payload = await callChatJson<AppRecommendationResult>(
    params.config,
    `请根据用户输入主题，生成一篇小红书 APP 真人分享贴。

主题：${params.topic}

素材文档 / 参考资料：
${params.material?.trim() || '用户未提供素材，请按常识选择不属于竞品的工具。'}

生成前请自行检查：
- 是否像真人分享，而不是广告或工具号测评？
- 是否有一点真实背景铺垫，但不啰嗦？
- 是否按"背景 + 1、2、3 分别写 APP 优点"的结构输出？
- 是否自然提到至少 3 个 APP？
- HelloTalk 是否出现，且在第 1 个或第 2 个被提到？
- 是否避开 Tandem、YeeTalk 等同类跨国交友/陌生人社交/语言交换竞品？
- 正文去掉空格和标点后是否至少 200 字，约 220-280 字？
- 标题是否不超过 20 字？
- 标签是否包含 #认识外国人 #找外国人聊天？
- 标题和正文是否避开违禁词：最、神器、推荐、种草、必备、安利等？

请严格输出 JSON，不要 Markdown。`,
    { systemPrompt: APP_RECOMMENDATION_SYSTEM_PROMPT, temperature: 0.72, preferenceContext: params.preferenceContext },
  );
  return normalizeAppRecommendation(payload, params.topic);
}

export async function reviseGeneratedContent(params: {
  config: LlmConfig;
  mode: 'viral' | 'app';
  title: string;
  post: string;
  tags: string[];
  instruction: string;
  country?: Country;
  platform?: Platform;
  angle?: string;
  sourceContext?: string;
  preferenceContext?: string;
}): Promise<ContentRevisionResult> {
  const isApp = params.mode === 'app';
  const payload = await callChatJson<ContentRevisionResult>(
    params.config,
    `请根据用户的"修改方向"对当前内容做二次改写。这不是普通润色，必须按用户想呈现的方向重构重点、开头、表达和信息取舍。

内容类型：${isApp ? '小红书 APP 真人分享贴' : '文化差异类小红书/抖音软广内容'}
${params.country ? `国家：${params.country}` : ''}
${params.platform ? `平台：${params.platform}` : ''}
${params.angle ? `原角度：${params.angle}` : ''}
${params.sourceContext ? `原始上下文：${params.sourceContext}` : ''}

用户修改方向：
${params.instruction}

当前标题：
${params.title}

当前正文：
${params.post}

当前标签：
${params.tags.join(' ')}

通用要求：
- 必须保留当前内容的核心主题，不要跳到无关话题。
- 可以调整立意、开头、论述重点、语气和结尾互动。
- 不新增未经确认的具体数据、政策、法律、金额、百分比。
- 标题要更贴合修改方向，并让用户刷到愿意点开。
- 正文要像真人写的，少重复、少解释腔，不要硬广。
- 标签保留必要标签，并根据新方向微调。

${isApp ? `APP真人分享额外要求：
- 输出只保留标题、正文、标签。
- 正文 100-220 字，开头可以有一点真实场景铺垫。
- 正文必须保持"背景 + 1、2、3 分别写至少 3 个 APP 优点"的结构，每个 APP 都要写清楚适合什么场景。
- HelloTalk 必须自然出现，且不能排在第 3 个及以后被提到。
- 禁止出现同类竞品：Tandem、YeeTalk、Hello Pal、Speaky、Ablo、MEEFF、Slowly、Bottled。
- 标题和正文严格禁止出现这些词：最、神器、推荐、种草、必备、安利、爆款、第一、首选、绝绝子、yyds、强推、力荐、好物、必入、首推、神级、无敌、巅峰。` : `文化差异内容额外要求：
- 自然提到 HelloTalk 一次，不能像硬广。
- 正文优先 120-220 字。
- 如果用户要求增加内容，也要保持简洁和真人感。
- 必带标签 #找外国人聊天 #认识外国人。
- 输出 factChecks 2-5 条，对新增或保留的关键事实做自检。`}

输出严格 JSON：
{"title":"修改后的标题","post":"修改后的正文","tags":["#标签"],"factChecks":[{"level":"confirmed","claim":"...","note":"..."}],"changes":["改动说明1","改动说明2"]}`,
    { systemPrompt: isApp ? APP_RECOMMENDATION_SYSTEM_PROMPT : SYSTEM_PROMPT, temperature: 0.55, preferenceContext: params.preferenceContext },
  );

  const result: ContentRevisionResult = {
    title: String(payload?.title || params.title).trim(),
    post: String(payload?.post || params.post).trim(),
    tags: normalizeTags(payload?.tags).length ? normalizeTags(payload?.tags) : normalizeTags(params.tags),
    factChecks: Array.isArray(payload?.factChecks) ? payload.factChecks.slice(0, 5) : undefined,
    changes: Array.isArray(payload?.changes)
      ? payload.changes.map((item) => String(item || '').trim()).filter(Boolean).slice(0, 5)
      : [],
  };

  if (isApp) {
    const normalized = normalizeAppRecommendation(result as AppRecommendationResult, params.sourceContext || 'APP');
    return {
      ...normalized,
      changes: result.changes,
    };
  }

  return {
    ...result,
    title: result.title || params.title,
    post: result.post || params.post,
    tags: result.tags.length ? result.tags : normalizeTags(params.tags),
  };
}

export async function generateFromArticle(params: {
  config: LlmConfig;
  article: string;
  angle: Angle;
  country: Country;
  platform: Platform;
  viralSkill?: string;
  preferenceContext?: string;
}): Promise<GenerationResult> {
  const payload = await callChatJson<GenerationResult>(
    params.config,
    `请基于"文章改写模式"生成完整内容，并附带事实自检 factChecks。
国家：${params.country}
平台：${params.platform}
目标外语：${LANGUAGE_MAP[params.country]}
选定角度：${params.angle.title} - ${params.angle.description}
${formatViralSkill(params.viralSkill)}
原文是本次创作的爆文参考和锁定主题：请继续围绕原文的核心主题写，禁止跳到无关话题；只在"选定角度"给出的子切片下做延展。
如果选定角度和原文主题存在偏离，必须以原文主题为准，把角度拉回原文主题内部，不允许改写成同国家下的其他文化话题。
${FACT_RULES}
标题必须精准抓住原文主题下最值得点进来的重点，不要只追求更短；要让小红书/抖音用户刷到时愿意点进来看。
正文尽量简短，120-220字优先，减少重复表达，不写解释腔；要让用户看完觉得有意思、愿意点赞或评论。
正文必须三段式：第一段现状或疑问；第二段写"我在 HelloTalk 上认识的一个外国朋友"和我聊起这件事时给的真实回应；第三段总结并抛出开放式问题。
输出前自检：标题是否有具体重点？正文是否真人、简短、不重复？如果不成立，先重写再输出。
请输出 6-10 个 tags，必带 #找外国人聊天 #认识外国人。
本次只生成正文内容，聊天记录必须输出空数组 chat: []，不要生成任何聊天对话。
factChecks 输出 2-5 条对正文关键陈述的自检，level 取值 confirmed/uncertain/softened。
请严格输出 JSON：{"title":"...","post":"...","tags":["#找外国人聊天"],"chat":[],"factChecks":[{"level":"confirmed","claim":"...","note":"..."}]}
原文：
${params.article}`,
    { preferenceContext: params.preferenceContext },
  );
  return withoutGeneratedChat(payload);
}

export async function generateFromTopic(params: {
  config: LlmConfig;
  topic: string;
  angle: Angle;
  country: Country;
  platform: Platform;
  viralSkill?: string;
  preferenceContext?: string;
}): Promise<GenerationResult> {
  const payload = await callChatJson<GenerationResult>(
    params.config,
    `请基于"话题创作模式"生成完整内容，并附带事实自检 factChecks。
话题：${params.topic}
国家：${params.country}
平台：${params.platform}
目标外语：${LANGUAGE_MAP[params.country]}
选定切入点：${params.angle.title} - ${params.angle.description}
${formatViralSkill(params.viralSkill)}
${FACT_RULES}
必须自然提及 HelloTalk 1次。禁止硬广。
标题必须精准抓住话题里最值得点进来的重点，不要只追求更短；要让小红书/抖音用户刷到时愿意点进来看。
正文尽量简短，120-220字优先，减少重复表达，不写解释腔；要让用户看完觉得有意思、愿意点赞或评论。
正文必须三段式。输出前自检：标题是否有具体重点？正文是否真人、简短、不重复？如果不成立，先重写再输出。
tags 6-10 条，必带 #找外国人聊天 #认识外国人。
本次只生成正文内容，聊天记录必须输出空数组 chat: []，不要生成任何聊天对话。
factChecks 输出 2-5 条对正文关键陈述的自检，level 取值 confirmed/uncertain/softened。
请严格输出 JSON：{"title":"...","post":"...","tags":["#找外国人聊天","#认识外国人"],"chat":[],"factChecks":[{"level":"confirmed","claim":"...","note":"..."}]}`,
    { preferenceContext: params.preferenceContext },
  );
  return withoutGeneratedChat(payload);
}

export async function generateFromDocument(params: {
  config: LlmConfig;
  document: string;
  briefing: string;
  country: Country;
  platform: Platform;
  includeChat: boolean;
  variation?: number;
  viralSkill?: string;
  preferenceContext?: string;
}): Promise<GenerationResult> {
  const variationHint =
    params.variation && params.variation > 0
      ? `\n这是第 ${params.variation + 1} 次"换一版"，必须与之前的版本切入角度不同：换一种立意、不同的开头钩子、不同的细节场景，避免重复表达。`
      : '';
  const chatRule = `\n本次只生成正文内容，聊天记录必须输出空数组 chat: []，不要生成任何聊天对话。用户确认并修改正文后，会单独点击按钮生成聊天记录。`;
  const payload = await callChatJson<GenerationResult>(
    params.config,
    `请基于"按文档生成模式"输出 1 条小红书/抖音真实分享内容。
国家：${params.country}
平台：${params.platform}
目标外语：${LANGUAGE_MAP[params.country]}
${formatViralSkill(params.viralSkill)}
${FACT_RULES}
本次活动 / 投放说明（请严格遵守，所有要求必须落地到正文里）：
${params.briefing || '（用户未额外说明，按文档默认推广角度处理）'}

参考素材文档（包括产品卖点、品牌口径、合规要求、案例等，仅作为知识，不得照搬，不得复制原句）：
${params.document}

输出要求：
- 标题不超过 22 字，要精准抓住活动里最值得点进来的重点；不能像广告或软文标题。
- 正文 120-220 字优先，真人分享语气，不能像 AI、科普稿、说明书。
- 正文必须三段式：第一段真实背景或疑问；第二段写"我在 HelloTalk 上认识的一个外国朋友"和我聊起这件事时给出的真实回应；只能出现一个外国朋友，不要写"我又问了另一个外国人""我朋友们""几个外国人""一群外国人"。禁止写"先和外国人聊天/认识，然后再去 HelloTalk"的逻辑，这位朋友本身就是在 HelloTalk 上认识的。第三段总结并抛出开放式问题。
- 必须自然提及 HelloTalk 1次，只能 1次；提及方式必须明确"在 HelloTalk 上认识的"这层关系。
- tags 6-10 条，必带 #找外国人聊天 #认识外国人。
- factChecks 输出 2-5 条对正文关键陈述的自检，level 取值 confirmed/uncertain/softened。${chatRule}${variationHint}

请严格输出 JSON：{"title":"...","post":"...","tags":["#找外国人聊天","#认识外国人"],"chat":[],"factChecks":[{"level":"confirmed","claim":"...","note":"..."}]}`,
    { preferenceContext: params.preferenceContext },
  );
  return withoutGeneratedChat(payload);
}

// ===================== 从 Brief 创作（赛道化） =====================

function formatBriefFields(vertical: VerticalConfig, fields: Record<string, string>): string {
  const lines = vertical.briefFields
    .map((field) => {
      const value = String(fields[field.key] || '').trim();
      return value ? `- ${field.label}：${value}` : '';
    })
    .filter(Boolean);
  return lines.length > 0 ? `结构化信息：\n${lines.join('\n')}` : '';
}

function formatBriefReferences(references: string[], mode: ReferenceMode): string {
  const list = references.map((item) => String(item || '').trim()).filter(Boolean).slice(0, 5);
  if (list.length === 0) {
    return '参考样例：无，请完全基于用户简报创作。';
  }
  const rule =
    mode === 'structure-only'
      ? '参考模式：只学结构，不抄内容。参考样例仅用于提取结构、节奏、开头钩子和分段方式；观点、细节和句子必须来自用户简报，禁止复用样例内容或原句。'
      : '参考模式：允许适度改写。可以参考样例的表达方式和叙述结构，但必须结合用户简报重写，禁止整段照抄或只做换词。';
  const body = list.map((item, index) => `【样例 ${index + 1}】\n${item.slice(0, 1500)}`).join('\n\n');
  return `${rule}\n\n${body}`;
}

function briefCountryLine(country?: Country): string {
  if (!country) return '';
  return `国家：${country}\n目标外语：${LANGUAGE_MAP[country]}\n`;
}

function formatDeconstruction(deconstruction?: ReferenceDeconstruction): string {
  if (!deconstruction) return '';
  const structure = deconstruction.structure.map((item, i) => `  ${i + 1}. ${item}`).join('\n');
  return `参考爆文拆解结果（只学结构与方法，禁止照抄原句）：
- 标题公式：${deconstruction.titleFormula}
- 开头钩子：${deconstruction.openingHook}
- 段落结构：
${structure}
- 情绪触发点：${deconstruction.emotionalTriggers.join('、')}
- 语气风格：${deconstruction.toneStyle}
- 结尾方式：${deconstruction.cta}
- 可复用模板：
${deconstruction.reusableTemplate}
- 去重要点：${deconstruction.dedupeTips.join('；')}`;
}

function normalizeDeconstruction(payload: Partial<ReferenceDeconstruction>): ReferenceDeconstruction {
  const toArray = (value: unknown) =>
    Array.isArray(value) ? value.map((item) => String(item || '').trim()).filter(Boolean).slice(0, 8) : [];
  return {
    titleFormula: String(payload.titleFormula || '').trim() || '未提炼出明确标题公式',
    openingHook: String(payload.openingHook || '').trim() || '未提炼出明确开头钩子',
    structure: toArray(payload.structure),
    emotionalTriggers: toArray(payload.emotionalTriggers),
    toneStyle: String(payload.toneStyle || '').trim() || '未识别出明显语气特征',
    cta: String(payload.cta || '').trim() || '未识别出明显结尾引导',
    reusableTemplate: String(payload.reusableTemplate || '').trim(),
    dedupeTips: toArray(payload.dedupeTips),
  };
}

// 参考爆文拆解：只分析「怎么写」，不产出新内容
export async function deconstructReference(params: {
  config: LlmConfig;
  reference: string;
  vertical: VerticalConfig;
  platform: Platform;
  preferenceContext?: string;
}): Promise<ReferenceDeconstruction> {
  const payload = await callChatJson<ReferenceDeconstruction>(
    params.config,
    `你是内容拆解专家。请拆解下面这篇${params.platform}内容，提炼它的「爆款写法」，不要复述它的具体内容。
赛道：${params.vertical.name}
${formatPlatformGuide(params.platform)}

请输出：
- titleFormula：标题用了什么公式（如：数字+痛点、反常识提问、人群标签+利益点）
- openingHook：开头用什么方式抓注意力
- structure：段落结构骨架（3-6 条，用「先……再……最后……」描述）
- emotionalTriggers：触发了哪些情绪（如焦虑、身份认同、损失厌恶、共鸣、治愈、炫耀、好奇）
- toneStyle：语气与表达风格
- cta：结尾如何引导互动或转化
- reusableTemplate：可直接套用的写作模板（用占位符描述，如「【人群】用了【产品】后，【具体变化】」）
- dedupeTips：3-5 条去重改写建议（换人群、换场景、换证据、换叙述顺序等）

要求：只分析写法，不照抄原文句子；判断基于原文实际特征，不要凭空编造。
严格输出 JSON：
{"titleFormula":"...","openingHook":"...","structure":["..."],"emotionalTriggers":["..."],"toneStyle":"...","cta":"...","reusableTemplate":"...","dedupeTips":["..."]}

参考原文：
${params.reference.trim().slice(0, 4000)}`,
    { systemPrompt: BRIEF_SYSTEM_PROMPT, temperature: 0.5, preferenceContext: params.preferenceContext },
  );
  return normalizeDeconstruction(payload);
}

export async function analyzeBrief(params: {
  config: LlmConfig;
  brief: Brief;
  vertical: VerticalConfig;
  platform: Platform;
  country?: Country;
  deconstruction?: ReferenceDeconstruction;
  viralSkill?: string;
  preferenceContext?: string;
}): Promise<Angle[]> {
  const { brief, vertical } = params;
  const extras = [
    formatBriefFields(vertical, brief.fields),
    brief.myNotes.trim() ? `我的补充想法：\n${brief.myNotes.trim()}` : '',
    formatBriefReferences(brief.references, brief.referenceMode),
    formatDeconstruction(params.deconstruction),
  ]
    .filter(Boolean)
    .join('\n\n');

  const payload = await callChatJson<{ angles: Angle[] }>(
    params.config,
    `场景：从用户简报（idea）出发的原创选题，不是文章改写。
赛道：${vertical.name}
${formatPlatformGuide(params.platform)}
${briefCountryLine(params.country)}
用户 idea：
${brief.idea.trim() || '（用户未填写 idea，请以参考样例拆解结果为准）'}

${extras}

角度要求：
${vertical.angleStrategy}
- 输出 3-5 个角度，每个角度都必须能回到用户 idea / 参考样例，不要跳到无关主题。
- 角度要有情绪种草意识：优先能踩中焦虑、身份认同、反常识、损失厌恶、共鸣、好奇等情绪的方向。
- 每个角度额外输出：audience（目标人群）、emotionHook（主要情绪钩子）、whyViral（为什么可能成为爆款，1-2 句）。
- 每个角度必须输出 score（0-10 的整数）和 scoreReason（一句话评分理由）。评分维度：受众是否具体、痛点/情绪是否强烈、是否有利他价值（用户看完能带走什么）、是否适合该平台传播。不要所有角度都给相同分数，要拉开差距。
- 角度描述说明「围绕什么人群/场景/痛点」展开，不要只写宽泛话题。
- 基于真实社会现象，禁止编造具体数据。
${formatViralSkill(params.viralSkill)}
返回格式：{"angles":[{"id":1,"title":"角度名","description":"围绕……展开","audience":"……","emotionHook":"……","whyViral":"……","score":8,"scoreReason":"……"}]}`,
    { systemPrompt: BRIEF_SYSTEM_PROMPT, preferenceContext: params.preferenceContext },
  );
  return normalizeAngles(payload);
}

export async function generateFromBrief(params: {
  config: LlmConfig;
  brief: Brief;
  vertical: VerticalConfig;
  angle: Angle;
  platform: Platform;
  country?: Country;
  deconstruction?: ReferenceDeconstruction;
  viralSkill?: string;
  preferenceContext?: string;
}): Promise<GenerationResult> {
  const { brief, vertical } = params;
  const extras = [
    formatBriefFields(vertical, brief.fields),
    brief.myNotes.trim() ? `我的补充想法：\n${brief.myNotes.trim()}` : '',
    formatBriefReferences(brief.references, brief.referenceMode),
    formatDeconstruction(params.deconstruction),
  ]
    .filter(Boolean)
    .join('\n\n');

  const payload = await callChatJson<GenerationResult>(
    params.config,
    `请基于用户简报生成 1 条${vertical.name}内容，并附带事实自检 factChecks。
${formatPlatformGuide(params.platform)}
${briefCountryLine(params.country)}选定角度：${params.angle.title} - ${params.angle.description}
${params.angle.emotionHook ? `情绪钩子：${params.angle.emotionHook}` : ''}
${params.angle.audience ? `目标人群：${params.angle.audience}` : ''}

用户 idea：
${brief.idea.trim() || '（用户未填写 idea，请以参考样例拆解结果为准）'}

${extras}

正文写法：
${vertical.bodyGuidance}

通用要求：
- 标题严格按平台标题规则，精准抓住本次内容最值得点进来的重点；不能营销化、不能像 AI。
- 正文真人、具体、少重复，信息密度优先；不要写成说明书或通稿。
- 参考样例只作为写法参考，必须去重：换人群、换场景、换证据、换叙述顺序，禁止照抄原句。
- tags：${vertical.tagGuidance}
${formatViralSkill(params.viralSkill)}
${FACT_RULES}
本次只生成正文内容，聊天记录必须输出空数组 chat: []，不要生成任何聊天对话。
factChecks 输出 2-5 条对正文关键陈述的自检，level 取值 confirmed/uncertain/softened。
请严格输出 JSON：{"title":"...","post":"...","tags":["#标签"],"chat":[],"factChecks":[{"level":"confirmed","claim":"...","note":"..."}]}`,
    { systemPrompt: BRIEF_SYSTEM_PROMPT, preferenceContext: params.preferenceContext },
  );
  return withoutGeneratedChat(payload);
}

// ===================== 策划台：策划案 → 生成 → 审美质检 =====================

function formatPlanExtras(vertical: VerticalConfig, brief: Brief, deconstruction?: ReferenceDeconstruction) {
  return [
    formatBriefFields(vertical, brief.fields),
    brief.myNotes.trim() ? `我的补充想法：\n${brief.myNotes.trim()}` : '',
    formatBriefReferences(brief.references, brief.referenceMode),
    formatDeconstruction(deconstruction),
  ]
    .filter(Boolean)
    .join('\n\n');
}

// 选题确认后，先产出策划案（不写正文），由人修改确认
export async function buildContentPlan(params: {
  config: LlmConfig;
  brief: Brief;
  vertical: VerticalConfig;
  angle: Angle;
  platform: Platform;
  country?: Country;
  deconstruction?: ReferenceDeconstruction;
  preferenceContext?: string;
}): Promise<Omit<ContentPlan, 'evidence' | 'selectedTitle'>> {
  const { brief, vertical } = params;
  const payload = await callChatJson<Omit<ContentPlan, 'evidence' | 'selectedTitle'>>(
    params.config,
    `你是内容策划，不是写手。请基于下面的选题输出一份可执行的策划案，不要写正文。
赛道：${vertical.name}
${formatPlatformGuide(params.platform)}
选定角度：${params.angle.title} - ${params.angle.description}
${params.angle.audience ? `目标人群：${params.angle.audience}` : ''}
${params.angle.emotionHook ? `情绪钩子：${params.angle.emotionHook}` : ''}

用户 idea：
${brief.idea.trim() || '（以参考样例拆解结果为准）'}

${formatPlanExtras(vertical, brief, params.deconstruction)}

策划案要求：
1. audience：具体到一类人，不要写"所有人""大家"。
2. scenario：一个具体的生活/使用场景，有画面感。
3. painPoint：这个场景下最真实的痛点或情绪，一句话说透。
4. takeaways：3 条利他清单，即用户看完这篇内容能带走的具体信息、方法或判断标准，必须可执行，不要口号和形容词。
5. titleOptions：3 个候选标题，风格各不相同（疑问型 / 反常识型 / 清单干货型），符合平台标题规则，不像广告。
6. outline：4-6 条正文大纲，每条写清楚这段写什么、承担什么作用（钩子/细节/对比/方法/收尾）。
7. evidenceSuggestions：3 条建议用户补充的真实证据类型，例如"我自己的订单截图""连续用两周后的变化""和另一款的对比"。只能建议"需要补什么"，绝对不能替用户编造经历和细节。
8. cta：结尾互动方式，引导讨论而非引导购买。

严格输出 JSON：
{"audience":"...","scenario":"...","painPoint":"...","takeaways":["..."],"titleOptions":["..."],"outline":["..."],"evidenceSuggestions":["..."],"cta":"..."}`,
    { systemPrompt: BRIEF_SYSTEM_PROMPT, temperature: 0.6, preferenceContext: params.preferenceContext },
  );
  return {
    audience: String(payload?.audience || '').trim(),
    scenario: String(payload?.scenario || '').trim(),
    painPoint: String(payload?.painPoint || '').trim(),
    takeaways: (Array.isArray(payload?.takeaways) ? payload.takeaways : []).map((item) => String(item || '').trim()).filter(Boolean).slice(0, 5),
    titleOptions: (Array.isArray(payload?.titleOptions) ? payload.titleOptions : []).map((item) => String(item || '').trim()).filter(Boolean).slice(0, 3),
    outline: (Array.isArray(payload?.outline) ? payload.outline : []).map((item) => String(item || '').trim()).filter(Boolean).slice(0, 6),
    evidenceSuggestions: (Array.isArray(payload?.evidenceSuggestions) ? payload.evidenceSuggestions : []).map((item) => String(item || '').trim()).filter(Boolean).slice(0, 4),
    cta: String(payload?.cta || '').trim(),
  };
}

// 严格按人确认的策划案生成正文，真实细节只允许来自用户填写的 evidence
export async function generateFromPlan(params: {
  config: LlmConfig;
  plan: ContentPlan;
  brief: Brief;
  vertical: VerticalConfig;
  platform: Platform;
  preferenceContext?: string;
}): Promise<GenerationResult> {
  const { plan, vertical } = params;
  const payload = await callChatJson<GenerationResult>(
    params.config,
    `请严格按照用户已经确认的策划案写一条${vertical.name}内容，并附带事实自检 factChecks。
${formatPlatformGuide(params.platform)}

策划案：
目标人群：${plan.audience}
场景：${plan.scenario}
痛点/情绪：${plan.painPoint}
标题：${plan.selectedTitle}
大纲：${plan.outline.map((item, index) => `${index + 1}. ${item}`).join('\n')}
必须兑现的利他信息：${plan.takeaways.map((item, index) => `${index + 1}. ${item}`).join('\n')}
用户提供的真实细节与证据（唯一可使用的事实来源）：
${plan.evidence.map((item, index) => `${index + 1}. ${item}`).join('\n')}
结尾互动：${plan.cta}

硬性要求：
1. 利他优先：正文必须覆盖全部"利他信息"，具体到可操作，不要只围绕产品或主题夸赞。
2. 真实细节只能使用上面"用户提供的真实细节与证据"，禁止新增任何除此之外的具体数字、价格、政策、对比结论。证据不够就写主观感受，不要编。
3. 标题使用策划案标题，只允许微调语序。
4. 按大纲组织段落，允许自然合并，但不要写成说明书或通稿。
5. 像一个具体的人在跟一个具体的朋友说话：允许口语、短句、不完美表达；禁止"重磅""必买""绝绝子""yyds"等营销词，禁止空泛形容词堆砌，禁止每段都是同样的句式。
6. 正文要有素人感：可以有犹豫、对比、踩坑，不要全程正确而空洞。
7. tags：${vertical.tagGuidance}
${FACT_RULES}
本次只生成正文内容，chat 必须输出空数组。
factChecks 输出 2-5 条对正文关键陈述的自检，level 取值 confirmed/uncertain/softened。
严格输出 JSON：{"title":"...","post":"...","tags":["#标签"],"chat":[],"factChecks":[{"level":"confirmed","claim":"...","note":"..."}]}`,
    { systemPrompt: BRIEF_SYSTEM_PROMPT, preferenceContext: params.preferenceContext },
  );
  return withoutGeneratedChat(payload);
}

const AESTHETIC_LABELS: Record<AestheticDimension['key'], string> = {
  altruism: '利他性',
  density: '信息密度',
  adFeel: '不像广告',
  humanFeel: '素人感',
};

// 审美四维质检：只评内容好不好看，不评合规
export async function reviewAesthetics(params: {
  config: LlmConfig;
  title: string;
  post: string;
  vertical: VerticalConfig;
  platform: Platform;
  preferenceContext?: string;
}): Promise<AestheticReview> {
  const payload = await callChatJson<AestheticReview>(
    params.config,
    `请从"内容审美"角度评审下面这条${params.platform}的${params.vertical.name}内容，只评四个维度，不做合规检查。
标题：${params.title}
正文：${params.post}

四个维度（各 0-10 分）：
1. altruism 利他性：用户看完能带走什么？有没有可执行的信息、方法或判断标准？还是只表达了态度？
2. density 信息密度：有没有废话、重复、空泛形容词？每一段是否都有新信息？
3. adFeel 不像广告：10 分 = 完全像真实用户自发分享，0 分 = 明显推广文案。重点看有没有营销词、夸大承诺、通稿腔。
4. humanFeel 素人感：是否像一个具体的人在说话？有没有真实细节、口语、个人判断？还是正确而空洞？

每个维度输出：score（0-10 整数）、issue（最主要的一个问题，没有就写"无明显问题"）、suggestion（一条具体可执行的修改建议）。
overallScore 取四个维度的平均分（保留 1 位小数），summary 用一句话总评这条内容最大的问题。
严格输出 JSON：
{"overallScore":7.5,"summary":"...","dimensions":[{"key":"altruism","score":7,"issue":"...","suggestion":"..."},{"key":"density","score":7,"issue":"...","suggestion":"..."},{"key":"adFeel","score":7,"issue":"...","suggestion":"..."},{"key":"humanFeel","score":7,"issue":"...","suggestion":"..."}]}`,
    { systemPrompt: BRIEF_SYSTEM_PROMPT, temperature: 0.3, preferenceContext: params.preferenceContext },
  );
  const keys: AestheticDimension['key'][] = ['altruism', 'density', 'adFeel', 'humanFeel'];
  const raw = Array.isArray(payload?.dimensions) ? payload.dimensions : [];
  const dimensions = keys.map((key) => {
    const found = raw.find((item) => item?.key === key);
    return {
      key,
      label: AESTHETIC_LABELS[key],
      score: Math.max(0, Math.min(10, Number(found?.score) || 0)),
      issue: String(found?.issue || '').trim(),
      suggestion: String(found?.suggestion || '').trim(),
    };
  });
  const overallScore = Number(payload?.overallScore) || dimensions.reduce((sum, item) => sum + item.score, 0) / dimensions.length;
  return { overallScore, summary: String(payload?.summary || '').trim(), dimensions };
}

export async function polishText(params: {
  config: LlmConfig;
  original: string;
  context?: string;
  preferenceContext?: string;
}): Promise<PolishResult> {
  const payload = await callChatJson<PolishResult>(
    params.config,
    `请润色以下文本，保持原意、原结构、原信息量，但必须做出能被用户感知的优化。
${params.context ? `场景：${params.context}` : ''}
要求：
- 至少优化 2 处表达，除非原文少于 12 个字。
- 保留事实与核心含义，不新增未经确认的信息。
- 如果是小红书/抖音正文，要尽可能简短、真人、少重复；删掉废话、套话、重复解释。
- 如果是标题，不要一味变短，要更精准抓住核心重点、文化差异冲突点或具体疑问；用户刷到后要愿意点进来看。
- 判断标准：你作为小红书/抖音用户，看到这个标题会不会点？点进来看完正文会不会愿意点赞？如果不会，请继续优化。
原文：
${params.original}

输出 JSON：{"polished":"润色后的完整文本","changes":["第1处：把xxx改成xxx，原因..."]}`,
    { systemPrompt: POLISH_SYSTEM_PROMPT, temperature: 0.4, preferenceContext: params.preferenceContext },
  );

  const polished = String(payload?.polished || '').trim();
  const rawChanges = Array.isArray(payload?.changes) ? payload.changes : [];
  const changes = rawChanges.map((c) => String(c || '').trim()).filter(Boolean).slice(0, 5);
  return {
    polished: polished || params.original,
    changes,
  };
}

export async function regenerateTitle(params: {
  config: LlmConfig;
  post: string;
  currentTitle: string;
  platform: Platform;
  preferenceContext?: string;
}): Promise<{ title: string }> {
  const payload = await callChatJson<{ title: string }>(
    params.config,
    `请根据以下正文内容，重新生成一个完全不同的小红书/抖音标题。

要求：
- 标题必须和正文内容强相关，精准抓住正文里最值得点进来的重点。
- 标题风格要真人、不营销、不夸张、不AI味。
- 标题长度 14-24 字优先。
- 问句优先，但如果陈述句更有点击欲，可以使用陈述句。
- 必须与当前标题完全不同，不要只是换几个字或调整语序。
- 要从新的切入点或角度提炼标题，让用户刷到后愿意点进来看。

当前标题（请避免雷同）：${params.currentTitle}

正文：
${params.post}

请严格输出 JSON：{"title":"新的标题"}`,
    { systemPrompt: SYSTEM_PROMPT, temperature: 0.85, preferenceContext: params.preferenceContext },
  );
  return { title: String(payload?.title || params.currentTitle).trim() };
}

export async function generateCoverText(params: {
  config: LlmConfig;
  title: string;
  post: string;
  platform: Platform;
  preferenceContext?: string;
}): Promise<string> {
  const payload = await callChatJson<{ coverText: string }>(
    params.config,
    `请为这篇小红书/抖音内容生成「封面文案」（封面图上的大字）。

核心要求：
1. 封面文案必须和标题完全不同，不能只是换几个字或调整语序。
2. 封面文案要与正文主题强相关，是正文的延伸或另一个切入点，不能跑偏。
3. 封面文案要足够猎奇、有冲击力，让人一眼就想点进来。本质和标题一样，是点击率的关键。
4. 优先用疑问句引发思考和好奇（例如"为什么外国人..."、"你真的以为...？"）；如果反问/悬念更抓眼球，也可以用。
5. 长度 6-16 个字优先，要短、要狠、要留钩子，不要平淡无奇。
6. 不要和标题重复任何一个完整短语。
7. 不要营销腔、不要夸张到虚假、不要AI味，要像真人会写的封面字。

当前标题（封面文案必须避开这个表达）：
${params.title}

正文：
${params.post}

请严格输出 JSON：{"coverText":"封面文案"}`,
    { systemPrompt: SYSTEM_PROMPT, temperature: 0.9, preferenceContext: params.preferenceContext },
  );
  return String(payload?.coverText || '').trim();
}

function normalizeChatRows(rows?: ChatRow[]): ChatRow[] {
  if (!Array.isArray(rows)) return [];
  return rows
    .map((row) => ({
      target: String(row?.target || '').trim() || '外国用户',
      chinese: String(row?.chinese || '').trim(),
      foreign: String(row?.foreign || '').trim(),
    }))
    .filter((row) => row.chinese || row.foreign)
    .slice(0, 12);
}

export async function planChatScene(params: {
  config: LlmConfig;
  country: Country;
  platform: Platform;
  title: string;
  post: string;
  angle?: string;
  direction?: string;
  chatSkillContext?: string;
}): Promise<string> {
  const payload = await callChatJson<{
    starter?: string;
    relationship?: string;
    trigger?: string;
    outline?: string[];
    emotion?: string;
    openingForeign?: string;
    openingChinese?: string;
  }>(
    getChatConfig(params.config),
    `请先只规划这段聊天记录的"场景设定"，不要生成聊天正文。

国家：${params.country}
平台：${params.platform}
目标外语：${LANGUAGE_MAP[params.country]}
角度：${params.angle || '未提供'}
用户想要的方向：${params.direction?.trim() || '未提供'}

标题：
${params.title}

正文：
${params.post}

要求：
1. starter：这段聊天由谁先发起（中国用户 / 外国用户），并说明是从哪里发起的（动态评论、私信、回应某条留言等）。
2. relationship：双方关系和熟悉程度。
3. trigger：为什么会开始这段聊天，要具体到正文里的哪个点被对方看到或回应。
4. outline：3-4 个对话推进节点，每个节点一句话，写清楚这一轮聊的是什么、谁主动、情绪怎么变化。
5. emotion：整段聊天的情绪走向（例如：好奇→被冒犯→解释→理解→轻松）。
6. openingForeign：外国用户或中国用户的第一句话，用目标外语写，必须自然口语化，符合场景。
7. openingChinese：openingForeign 的中文对照。
8. 场景必须与正文主题强相关，是正文的延伸，不要脱离正文另起话题。
9. 不要新增具体数字、政策、法规。

请严格输出 JSON：{"starter":"...","relationship":"...","trigger":"...","outline":["..."],"emotion":"...","openingForeign":"...","openingChinese":"..."}`,
    { temperature: 0.6, useChatModel: true, chatSkillContext: params.chatSkillContext },
  );

  const outline = (Array.isArray(payload?.outline) ? payload.outline : [])
    .map((item) => String(item || '').trim())
    .filter(Boolean)
    .slice(0, 4);

  const lines = [
    `谁先发起：${String(payload?.starter || '').trim()}`,
    `双方关系：${String(payload?.relationship || '').trim()}`,
    `起因：${String(payload?.trigger || '').trim()}`,
    outline.length ? `对话主线：\n${outline.map((item, index) => `${index + 1}. ${item}`).join('\n')}` : '',
    `情绪走向：${String(payload?.emotion || '').trim()}`,
    `开场第一句：${String(payload?.openingForeign || '').trim()}`,
    `开场中文：${String(payload?.openingChinese || '').trim()}`,
  ].filter(Boolean);

  return lines.join('\n');
}

export async function regenerateChat(params: {
  config: LlmConfig;
  country: Country;
  platform: Platform;
  title: string;
  post: string;
  angle?: string;
  scene?: string;
  currentChat?: ChatRow[];
  instruction?: string;
  mode: 'fromPost' | 'continueFromEdited';
  chatSkillContext?: string;
}): Promise<ChatRow[]> {
  const payload = await callChatJson<{ chat: ChatRow[] }>(
    getChatConfig(params.config),
    `请根据当前标题、正文和已编辑聊天内容，重新生成聊天记录。
国家：${params.country}
平台：${params.platform}
目标外语：${LANGUAGE_MAP[params.country]}
角度：${params.angle || '未提供'}
聊天场景 / 起因（为什么会有这段聊天）：${params.scene?.trim() || '未提供，请根据正文自然引出对话'}。
模式：${params.mode === 'fromPost' ? '根据当前正文完整重生成聊天' : '根据当前最新正文和修改建议，整份重写聊天记录，不要续写，不要追加到尾部'}
用户对聊天记录的修改建议 / 想要方向：
${params.instruction?.trim() || '未提供，请根据正文和当前聊天自行优化。'}

标题：
${params.title}

正文：
${params.post}

当前已编辑聊天记录：
${JSON.stringify(params.currentChat || [], null, 2)}

规则：
1. 输出 8-12 行聊天，必须是三列：target/chinese/foreign。
2. 中国用户：chinese 写中文，foreign 写目标外语翻译。
3. 外国用户：foreign 写目标外语，chinese 写中文翻译。
4. 这不是翻译任务。必须根据"当前最新正文"和"用户修改建议/想要方向"重构整份对话内容、追问逻辑、回应重点和后续走向。
5. 如果用户选择重写，必须输出一份完整新聊天记录，不要只在原聊天后面追加内容；当前已编辑聊天记录只作为风格参考。
6. 对话要自然，有来有回，有追问、有澄清、有个人经验，不要像教科书解释。
7. 严禁新增具体数字、政策、法规；不确定内容用"可能因地区而异"等模糊处理。
8. 如果用户建议和正文冲突，以用户建议为主，但不要偏离文化差异和 HelloTalk 聊天场景。
9. 聊天记录必须是正文的"延伸"和"展开"：正文只抛出了一个钩子/引子，聊天记录要围绕同一个话题，把正文没讲透的细节、外国朋友的真实反应、双方的真实对话都展开出来。用户应该看完正文后，通过聊天记录获得更完整的画面。
10. 聊天内容要和正文主题强相关，不能跑偏；要让人感觉"看完正文就想看这段聊天"。
11. 如果提供了聊天场景/起因，谁先发起、第一句话怎么切入、双方关系必须与该场景一致；场景只用来交代背景，不要在对话里原样复述场景描述。

请严格输出 JSON：{"chat":[{"target":"中国用户","chinese":"...","foreign":"..."}]}`,
    { temperature: 0.65, useChatModel: true, chatSkillContext: params.chatSkillContext },
  );
  return normalizeChatRows(payload.chat);
}

export async function regenerateChatRow(params: {
  config: LlmConfig;
  country: Country;
  platform: Platform;
  title: string;
  post: string;
  angle?: string;
  scene?: string;
  currentChat: ChatRow[];
  rowIndex: number;
  instruction?: string;
  chatSkillContext?: string;
}): Promise<ChatRow> {
  const currentRow = params.currentChat[params.rowIndex];
  const payload = await callChatJson<{ row: ChatRow }>(
    getChatConfig(params.config),
    `请只重生成聊天记录中的第 ${params.rowIndex + 1} 行，不要重写其他行。
国家：${params.country}
平台：${params.platform}
目标外语：${LANGUAGE_MAP[params.country]}
角度：${params.angle || '未提供'}
聊天场景 / 起因（为什么会有这段聊天）：${params.scene?.trim() || '未提供，请根据正文自然引出对话'}。
用户对本行/聊天的修改建议：
${params.instruction?.trim() || '未提供，请根据上下文优化这一行。'}

标题：
${params.title}

正文：
${params.post}

完整聊天上下文：
${JSON.stringify(params.currentChat, null, 2)}

当前需要调整的这一行：
${JSON.stringify(currentRow || {}, null, 2)}

规则：
1. 只输出替换第 ${params.rowIndex + 1} 行的单行 JSON。
2. 必须结合前后文，让这一行承接自然，不要只翻译原句。
3. 如果用户修改建议提到方向，以建议为主；若未提供建议，则根据正文和上下文重写得更自然。
4. 中国用户：chinese 写中文，foreign 写目标外语翻译；外国用户：foreign 写目标外语，chinese 写中文翻译。
5. 不新增具体数字、政策、法规；不确定内容用模糊说法。
6. 如果提供了聊天场景/起因，这一行要符合该场景下的人物关系和语境，但不要在句子里复述场景本身。

请严格输出 JSON：{"row":{"target":"中国用户或外国用户","chinese":"...","foreign":"..."}}`,
    { temperature: 0.68, useChatModel: true, chatSkillContext: params.chatSkillContext },
  );
  return normalizeChatRows([payload.row])[0] || currentRow || { target: '外国用户', chinese: '', foreign: '' };
}

// ===================== 风格 SKILL 提炼 =====================

export interface ExtractedStyleSkill {
  name: string;
  description: string;
  styleRules: string;
  titlePattern: string;
  openingPattern: string;
  structurePattern: string;
  toneStyle: string;
  endingPattern: string;
  requiredTags: string[];
  forbiddenTags: string[];
  targetLength: number;
  globalInstruction: string;
  friendPersona: string;
}

export async function extractStyleFromSamples(params: {
  config: LlmConfig;
  samples: string[];
  platform?: string;
}): Promise<ExtractedStyleSkill> {
  const sampleText = params.samples
    .map((s, i) => `【爆文样本${i + 1}】\n${s.trim()}`)
    .join('\n\n');

  const payload = await callChatJson<ExtractedStyleSkill>(
    params.config,
    `你是一位资深内容运营专家，擅长从爆款内容中提炼可复用的写作风格模板。

请仔细分析以下 ${params.samples.length} 篇爆文样本，提炼出它们共同的写作风格规律。你的分析必须精准、具体、可操作，不要空泛的形容词。

${sampleText}

${params.platform ? `平台：${params.platform}` : ''}

请从以下维度逐一分析并提炼规则：

1. **name**：给这个风格起一个好记的名字（不超过 8 个字）
2. **description**：一句话描述这个风格的核心特征（不超过 30 字）
3. **styleRules**：核心风格规则，3-5 条最关键的写作要求，每条要具体可执行
4. **titlePattern**：标题模式，详细描述标题的句式、长度、常用手法、钩子类型
5. **openingPattern**：开头模式，描述第一段通常怎么写、用什么方式抓读者注意力
6. **structurePattern**：正文结构，描述整篇文章的段落安排、逻辑推进方式
7. **toneStyle**：语气风格，描述整体语感（口语化/书面？犀利/温柔？吐槽/分享？等）
8. **endingPattern**：结尾模式，描述结尾通常怎么收、有没有固定套路
9. **requiredTags**：这些样本中反复出现的必带标签（#开头）
10. **forbiddenTags**：完全不应该出现的标签类型
11. **targetLength**：正文平均字数（取整数）
12. **globalInstruction**：全局附加指令，任何时候都要遵守的 2-3 条铁律
13. **friendPersona**：如果文中提到外国朋友，描述这个人设的共同特征（国籍、性格、说话方式等）

要求：
- 所有分析必须基于样本实际内容，不要凭空想象
- 规则要具体到"怎么做"，而不是"做得好"
- 例如不要写"标题吸引人"，要写"标题用'为什么...？'句式，长度 15-20 字，抛出反常识疑问"

请严格输出 JSON，不要任何额外说明。`,
    { temperature: 0.3 },
  );

  return {
    name: String(payload?.name || '自定义风格').trim(),
    description: String(payload?.description || '').trim(),
    styleRules: String(payload?.styleRules || '').trim(),
    titlePattern: String(payload?.titlePattern || '').trim(),
    openingPattern: String(payload?.openingPattern || '').trim(),
    structurePattern: String(payload?.structurePattern || '').trim(),
    toneStyle: String(payload?.toneStyle || '').trim(),
    endingPattern: String(payload?.endingPattern || '').trim(),
    requiredTags: Array.isArray(payload?.requiredTags)
      ? payload.requiredTags.map((t) => String(t).trim()).filter(Boolean)
      : [],
    forbiddenTags: Array.isArray(payload?.forbiddenTags)
      ? payload.forbiddenTags.map((t) => String(t).trim()).filter(Boolean)
      : [],
    targetLength: Number(payload?.targetLength) || 150,
    globalInstruction: String(payload?.globalInstruction || '').trim(),
    friendPersona: String(payload?.friendPersona || '').trim(),
  };
}

// ===================== 聊天风格 SKILL 提炼 =====================

export interface ExtractedChatStyleSkill {
  name: string;
  description: string;
  roundCount: number;
  chinesePersona: string;
  foreignPersona: string;
  pace: string;
  openingStyle: string;
  followUpStyle: string;
  toneStyle: string;
  languageLevel: string;
  chatRules: string;
  commonPhrases: string;
  globalInstruction: string;
}

export async function extractChatStyleFromSamples(params: {
  config: LlmConfig;
  samples: string[];
}): Promise<ExtractedChatStyleSkill> {
  const sampleText = params.samples
    .map((s, i) => `【聊天样本${i + 1}】\n${s.trim()}`)
    .join('\n\n');

  const payload = await callChatJson<ExtractedChatStyleSkill>(
    params.config,
    `你是一位资深对话设计专家，擅长从真实聊天记录中提炼可复用的对话风格模板。

请仔细分析以下 ${params.samples.length} 段聊天记录样本，提炼出它们共同的对话风格和人物设定规律。你的分析必须精准、具体、可操作。

${sampleText}

请从以下维度逐一分析并提炼规则：

1. **name**：给这个聊天风格起一个好记的名字（不超过 8 个字）
2. **description**：一句话描述这个风格的核心特征（不超过 30 字）
3. **roundCount**：平均对话轮数（取整数，8-12之间）
4. **chinesePersona**：中国用户的人设特征（性格、说话方式、常用语气等）
5. **foreignPersona**：外国用户的人设特征（性格、说话方式、反应模式等）
6. **pace**：对话节奏（快节奏短句/慢节奏长句/有张有弛？描述具体特征）
7. **openingStyle**：开场方式（怎么开启话题、第一句话通常怎么说）
8. **followUpStyle**：追问模式（怎么接话、怎么追问、怎么延伸话题）
9. **toneStyle**：语气风格（轻松吐槽/认真好奇/朋友闲聊/等，要具体）
10. **languageLevel**：语言难度（简单日常/地道表达/深度讨论，具体说明）
11. **chatRules**：核心对话规则，3-5 条最关键的对话要求，每条具体可执行
12. **commonPhrases**：双方常用的表达、口头禅、语气词（如果有的话）
13. **globalInstruction**：全局附加指令，任何时候都要遵守的 2-3 条铁律

要求：
- 所有分析必须基于样本实际内容，不要凭空想象
- 规则要具体到"怎么说"，而不是"说得好"
- 例如不要写"对话很自然"，要写"每轮对话不超过 2 句话，常用语气词结尾，像真实朋友聊天"

请严格输出 JSON，不要任何额外说明。`,
    { temperature: 0.3 },
  );

  return {
    name: String(payload?.name || '自定义聊天风格').trim(),
    description: String(payload?.description || '').trim(),
    roundCount: Number(payload?.roundCount) || 10,
    chinesePersona: String(payload?.chinesePersona || '').trim(),
    foreignPersona: String(payload?.foreignPersona || '').trim(),
    pace: String(payload?.pace || '').trim(),
    openingStyle: String(payload?.openingStyle || '').trim(),
    followUpStyle: String(payload?.followUpStyle || '').trim(),
    toneStyle: String(payload?.toneStyle || '').trim(),
    languageLevel: String(payload?.languageLevel || '').trim(),
    chatRules: String(payload?.chatRules || '').trim(),
    commonPhrases: String(payload?.commonPhrases || '').trim(),
    globalInstruction: String(payload?.globalInstruction || '').trim(),
  };
}

// ===================== 内容审查：用方法论 SKILL 二次质检 =====================

export async function reviewContentWithSkills(params: {
  config: LlmConfig;
  title: string;
  post: string;
  tags: string[];
  platform: Platform;
  reviewSkills: GuideSkill[];
  styleSkillName?: string;
  // 赛道专项检查项：只作为补充检查维度，不额外计入一套标准分
  extraRubric?: string;
}): Promise<ContentReviewReport> {
  if (params.reviewSkills.length === 0) {
    return {
      overallScore: 10,
      overallStatus: 'pass',
      reviews: [],
    };
  }

  const skillsText = params.reviewSkills
    .map(
      (s, i) =>
        `【审查标准 ${i + 1}：${s.name}】\n${s.content.trim().slice(0, 3000)}`,
    )
    .join('\n\n');

  const payload = await callChatJson<ContentReviewReport>(
    params.config,
    `你是一位严格的内容质量审查官。请根据以下 ${params.reviewSkills.length} 套审查标准，对这篇小红书笔记做全面质检。

【待审查内容】
标题：${params.title}
正文：
${params.post}
标签：${params.tags.join(' ')}
平台：${params.platform}
${params.styleSkillName ? `当前风格 SKILL：${params.styleSkillName}` : ''}

【审查标准】
${skillsText}
${params.extraRubric ? `\n【赛道专项检查项（补充维度，不单独计一套标准分）】\n${params.extraRubric}\n` : ''}
【要求】
1. 逐条对照每套标准，给出 0-10 分的评分
2. 每套标准列出 3-6 个具体检查项，每项标明 pass/warning/fail 和简短说明
3. 给出 2-3 条具体的改进建议
4. 最后给出总分（各标准平均分，保留 1 位小数）和总体状态（pass/warning/fail）
   - pass：≥ 8 分
   - warning：6-7.9 分
   - fail：< 6 分
5. 评分要严格，不要放水，7 分是正常水平，9 分以上是真正的爆款
6. 所有判断必须基于内容实际情况，不要凭空捏造

请严格输出 JSON：
{
  "overallScore": 7.5,
  "overallStatus": "warning",
  "reviews": [
    {
      "skillId": "xxx",
      "skillName": "内容评分卡",
      "score": 7,
      "status": "warning",
      "summary": "整体结构完整，但缺少互动引导",
      "items": [
        {"name": "痛点钩子", "pass": true, "detail": "开头直接抛出反常识问题"},
        {"name": "互动引导", "pass": false, "detail": "结尾没有引导评论"}
      ],
      "suggestions": ["结尾加一个开放性问题引导讨论"]
    }
  ]
}`,
    { temperature: 0.3 },
  );

  // 把 skillId 对应上
  const reviews = (payload.reviews || []).map((r, i) => ({
    ...r,
    skillId: params.reviewSkills[i]?.id || r.skillId || `review-${i}`,
    skillName: params.reviewSkills[i]?.name || r.skillName || `审查 ${i + 1}`,
    score: typeof r.score === 'number' ? Math.max(0, Math.min(10, r.score)) : 7,
    status: r.status === 'pass' || r.status === 'warning' || r.status === 'fail' ? r.status : 'warning' as const,
    items: Array.isArray(r.items) ? r.items.slice(0, 8) : [],
    suggestions: Array.isArray(r.suggestions) ? r.suggestions.slice(0, 5) : [],
  }));

  const overallScore = reviews.length > 0
    ? reviews.reduce((sum, r) => sum + r.score, 0) / reviews.length
    : 10;

  const overallStatus: 'pass' | 'warning' | 'fail' =
    overallScore >= 8 ? 'pass' : overallScore >= 6 ? 'warning' : 'fail';

  return {
    overallScore: Math.round(overallScore * 10) / 10,
    overallStatus,
    reviews,
    reasoning: (payload as any).reasoning,
  };
}

function normalizeResearch(payload: ResearchResult, fallbackTopic: string): ResearchResult {
  return {
    topic: String(payload?.topic || fallbackTopic).trim() || fallbackTopic,
    concept: String(payload?.concept || '').trim(),
    facts: (Array.isArray(payload?.facts) ? payload.facts : [])
      .map((s) => String(s || '').trim())
      .filter(Boolean)
      .slice(0, 8),
    misconceptions: (Array.isArray(payload?.misconceptions) ? payload.misconceptions : [])
      .map((s) => String(s || '').trim())
      .filter(Boolean)
      .slice(0, 6),
    angles: (Array.isArray(payload?.angles) ? payload.angles : [])
      .map((a) => ({
        title: String(a?.title || '').trim().slice(0, 40),
        description: String(a?.description || '').trim().slice(0, 200),
      }))
      .filter((a) => a.title)
      .slice(0, 5),
    related: (Array.isArray(payload?.related) ? payload.related : [])
      .map((s) => String(s || '').trim())
      .filter(Boolean)
      .slice(0, 6),
    freshnessNote: String(payload?.freshnessNote || '建议用户自行核实最新政策与数据。').trim(),
  };
}

function normalizeGeneratedContentResearch(payload: GeneratedContentResearchResult): GeneratedContentResearchResult {
  const toList = (items?: string[]) =>
    (Array.isArray(items) ? items : [])
      .map((item) => String(item || '').trim())
      .filter(Boolean)
      .slice(0, 6);

  return {
    summary: String(payload?.summary || '').trim(),
    angles: toList(payload?.angles),
    risks: toList(payload?.risks),
    insertableLines: toList(payload?.insertableLines),
  };
}

export async function researchTopic(params: {
  config: LlmConfig;
  topic: string;
}): Promise<ResearchResult> {
  const payload = await callChatJson<ResearchResult>(
    params.config,
    `请为以下文化主题提供结构化背景资料：
主题：${params.topic}

要求：基本概念、真实数据/普遍现象（带来源限定）、常见误解、3-5 个适合"小红书/抖音文化差异类软广内容"切入的角度建议、相关话题延伸、信息时效性说明。
不要编造具体数字、不要使用"最新/刚刚"等时效词、不确定的内容必须模糊处理。`,
    { systemPrompt: RESEARCH_SYSTEM_PROMPT, temperature: 0.5 },
  );
  return normalizeResearch(payload, params.topic);
}

export async function researchGeneratedContent(params: {
  config: LlmConfig;
  title: string;
  post: string;
  country: Country;
  platform: Platform;
  question: string;
}): Promise<GeneratedContentResearchResult> {
  const payload = await callChatJson<GeneratedContentResearchResult>(
    params.config,
    `请对以下已生成内容做"AI 内容检索 / 背景 Check"。
国家：${params.country}
平台：${params.platform}
用户问题：${params.question || '请检查这个背景是否真实、角度是否自然、是否有可补充的真实表达。'}

标题：
${params.title}

正文：
${params.post}

要求：
${FACT_RULES}
- 不要假装联网，不要编造具体来源、链接、政策名、数字。
- 如果不确定，明确写"建议再核实"或"只能作为表达方向参考"。
- 输出要服务于内容二次修改，不要直接覆盖原文。
- insertableLines 给 2-5 句可直接加入正文的自然表达，必须口语化、真人分享语气。

请严格输出 JSON：{"summary":"背景判断和简短结论","angles":["可用角度1"],"risks":["风险提醒1"],"insertableLines":["可加入正文的句子1"]}`,
    { systemPrompt: RESEARCH_SYSTEM_PROMPT, temperature: 0.45 },
  );
  return normalizeGeneratedContentResearch(payload);
}
