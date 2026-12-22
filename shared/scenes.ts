/**
 * 场景预设：前后端共用。
 * 四个场景对应 Vidu S3-Editing 实时版的常见克隆直播用法。
 */
export type SceneId = 'character' | 'outfit' | 'background' | 'style';

export interface ScenePreset {
  id: SceneId;
  name: string;
  tag: string;
  desc: string;
  /** 发送给 Vidu 的编辑指令模板，<Image1> 引用参考图 */
  prompt: string;
  /** 内置示例参考图（程序化生成，随仓库分发） */
  sampleImage: string;
  sampleName: string;
  accent: string;
}

export const SCENES: ScenePreset[] = [
  {
    id: 'character',
    name: '角色替换',
    tag: '换人',
    desc: '把镜头里的你换成参考图中的角色，动作与表情照常。',
    prompt:
      '将画面中的主角替换为<Image1>中的人物，保留原有动作、表情与镜头节奏，五官特征与<Image1>保持一致，光照自然融合。',
    sampleImage: '/presets/character-sample.jpg',
    sampleName: '示例角色',
    accent: '#8b7cff',
  },
  {
    id: 'outfit',
    name: '虚拟换衣',
    tag: '换装',
    desc: '不下播直接换穿搭，衣服随动作自然跟随。',
    prompt:
      '为画面中的人物换上<Image1>中的服装，保持姿态、身体结构与动作不变，服装随动作自然跟随，材质与光照自然。',
    sampleImage: '/presets/outfit-blazer.jpg',
    sampleName: '示例服装',
    accent: '#ff7ab6',
  },
  {
    id: 'background',
    name: '背景替换',
    tag: '换景',
    desc: '人物不动，直播间环境秒变参考场景。',
    prompt:
      '将画面背景替换为<Image1>中的场景，保持人物主体、动作与镜头节奏不变，光照与透视自然匹配。',
    sampleImage: '/presets/bg-beach.jpg',
    sampleName: '海滩示例',
    accent: '#4fe3d0',
  },
  {
    id: 'style',
    name: '风格渲染',
    tag: '换风格',
    desc: '整段画面按参考图重绘，变成另一种视觉风格。',
    prompt:
      '将整段画面转换为<Image1>的视觉风格，保持人物动作、构图与镜头运动不变。',
    sampleImage: '/presets/style-watercolor.jpg',
    sampleName: '水彩示例',
    accent: '#f5b94a',
  },
];

export function sceneById(id: string): ScenePreset {
  return SCENES.find((s) => s.id === id) ?? SCENES[0];
}
