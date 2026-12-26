import type { ActionId } from './boneTypes';

export type Lang = 'vi' | 'en';

export interface UiStrings {
  appTitle: string;
  tabSettings: string;
  tabTricks: string;
  secCursorStyle: string;
  secToyAndSize: string;
  secBehaviorAndSound: string;
  modeNormal: string;
  modeSmooth3d: string;
  modeIllustrated: string;
  companionModeLabel: string;
  modeCursor: string;
  modeWander: string;
  wanderToolLabel: string;
  toolNormal: string;
  toolToy: string;
  toolGlove: string;
  toastNormal: string;
  toastToy: string;
  toastGlove: string;
  petHeart: string;
  petWoof: string;
  wanderAvoidLabel: string;
  windowPerchLabel: string;
  sandboxHint: string;
  ptrSystem: string;
  ptrPet: string;
  ptrBall: string;
  ptrBone: string;
  winNativeCursorHint: string;
  labelHotkey: string;
  labelRunAtStartup: string;
  labelToyColor: string;
  labelPetSize: string;
  labelToySize: string;
  labelToyFollowDistance: string;
  labelApproachToyOnIdle: string;
  labelFollowSpeed: string;
  labelOpacity: string;
  labelIdleStyle: string;
  idlePlayful: string;
  idleCalm: string;
  idleAwake: string;
  labelDustPuffs: string;
  labelShowBubbles: string;
  labelSoundEnabled: string;
  labelSoundVolume: string;
  btnTestSound: string;
  labelCustomSound: string;
  btnChooseAudio: string;
  customSoundDefault: string;
  btnResetCustomSoundTitle: string;
  customSoundError: string;
  previewTitle: string;
  previewHint: string;
  previewBtnA: string;
  previewBtnB: string;
  previewReset: string;
  previewClicks: (n: number) => string;
  statusChewing: string;
  statusPlayingToy: string;
  tricksTitle: string;
  tricksHint: string;
  btnPlay: string;
  btnPause: string;
  btnShowBones: string;
  actions: Record<ActionId, string>;
}

export const UI_STRINGS: Record<Lang, UiStrings> = {
  vi: {
    appTitle: 'Pom Cursor',
    tabSettings: 'Cài đặt',
    tabTricks: 'Hành động',
    secCursorStyle: 'Kiểu con trỏ',
    secToyAndSize: 'Đồ chơi & Kích thước',
    secBehaviorAndSound: 'Hành vi & Âm thanh',
    modeNormal: 'Chuột thường',
    modeSmooth3d: 'Cún 3D',
    modeIllustrated: 'Cún 2D',
    companionModeLabel: 'Chế độ đồng hành',
    modeCursor: 'Đuổi con trỏ',
    modeWander: 'Tự chơi trên màn',
    wanderToolLabel: 'Dụng cụ tương tác',
    toolNormal: 'Bình thường',
    toolToy: 'Cầm đồ chơi',
    toolGlove: 'Găng tay',
    toastNormal: 'Né chuột',
    toastToy: 'Đồ chơi!',
    toastGlove: 'Găng tay!',
    petHeart: '♥',
    petWoof: 'Woof!',
    wanderAvoidLabel: 'Khoảng cách né chuột',
    windowPerchLabel: 'Đậu lên nóc cửa sổ',
    sandboxHint: 'Kéo hoặc lắc thanh cửa sổ giả lập để thử đậu nóc & rơi lăn; chọn Găng tay để bế cún.',
    ptrSystem: 'Mũi tên thật',
    ptrPet: 'Cún làm trỏ',
    ptrBall: 'Quả bóng',
    ptrBone: 'Khúc xương',
    winNativeCursorHint: 'Trên Windows, mũi tên gốc tự đổi thành đồ chơi (không bị chồng 2 chuột).',
    labelHotkey: 'Phím tắt nhanh',
    labelRunAtStartup: 'Khởi động cùng hệ thống',
    labelToyColor: 'Màu đồ chơi',
    labelPetSize: 'Kích thước cún',
    labelToySize: 'Kích thước đồ chơi',
    labelToyFollowDistance: 'Khoảng cách với đồ chơi',
    labelApproachToyOnIdle: 'Tự lại gần đồ chơi khi nghỉ',
    labelFollowSpeed: 'Tốc độ đuổi theo',
    labelOpacity: 'Độ rõ nét',
    labelIdleStyle: 'Khi đứng yên',
    idlePlayful: 'Nghịch ngợm',
    idleCalm: 'Yên tĩnh',
    idleAwake: 'Tỉnh táo (không ngủ)',
    labelDustPuffs: 'Hiệu ứng bụi chạy',
    labelShowBubbles: 'Bong bóng chữ (Woof! / Zzz)',
    labelSoundEnabled: 'Tiếng sủa nhẹ',
    labelSoundVolume: 'Âm lượng',
    btnTestSound: 'Nghe thử',
    labelCustomSound: 'Âm thanh sủa riêng',
    btnChooseAudio: 'Chọn file âm thanh',
    customSoundDefault: 'Mặc định',
    btnResetCustomSoundTitle: 'Mặc định',
    customSoundError: 'File tối đa 1.5 MB (.mp3, .wav, .ogg)',
    previewTitle: 'Xem trước trực tiếp',
    previewHint: 'Di chuyển, bấm trái/phải, cuộn chuột (Lăn) hoặc lắc nhanh (Xoay)',
    previewBtnA: 'Thử bấm A',
    previewBtnB: 'Thử bấm B',
    previewReset: 'Đặt lại',
    previewClicks: (n: number) => `Đã bấm: ${n}`,
    statusChewing: 'Đang gặm xương',
    statusPlayingToy: 'Đang vờn đồ chơi',
    tricksTitle: '16 Hành động của Cún',
    tricksHint: 'Chọn một động tác và hướng nhìn để xem chi tiết từng góc',
    btnPlay: '▶ Tạm dừng',
    btnPause: '❚❚ Đang phát',
    btnShowBones: 'Hiện khung xương',
    actions: {
      idle: 'Đứng thở',
      walk: 'Đi bộ',
      run: 'Chạy nhảy',
      sit: 'Ngồi ngoan',
      loading: 'Đuổi đuôi',
      lieDown: 'Nằm sấp',
      sleep: 'Ngủ say',
      wakeUp: 'Thức dậy',
      leftPaw: 'Vẫy chân trái',
      rightPaw: 'Vẫy chân phải',
      bothPaws: 'Chụm hai chân',
      spin: 'Xoay vòng',
      pant: 'Thè lưỡi vẫy đuôi',
      stretch: 'Vươn vai',
      bark: 'Sủa vui',
      roll: 'Lộn nhào',
    },
  },
  en: {
    appTitle: 'Pom Cursor',
    tabSettings: 'Settings',
    tabTricks: 'Tricks',
    secCursorStyle: 'Cursor Style',
    secToyAndSize: 'Toy & Size',
    secBehaviorAndSound: 'Behavior & Sound',
    modeNormal: 'Standard',
    modeSmooth3d: '3D Pup',
    modeIllustrated: '2D Pup',
    companionModeLabel: 'Companion mode',
    modeCursor: 'Follow cursor',
    modeWander: 'Desktop wander',
    wanderToolLabel: 'Interaction tool',
    toolNormal: 'Normal',
    toolToy: 'Toy lure',
    toolGlove: 'Glove',
    toastNormal: 'Avoid mode',
    toastToy: 'Toy lure!',
    toastGlove: 'Glove mode!',
    petHeart: '♥',
    petWoof: 'Woof!',
    wanderAvoidLabel: 'Avoidance radius',
    windowPerchLabel: 'Perch on window top',
    sandboxHint: 'Drag or shake the mock window bar to test perching & tumble; use Glove to pick up.',
    ptrSystem: 'OS Cursor',
    ptrPet: 'Pet Cursor',
    ptrBall: 'Ball',
    ptrBone: 'Bone',
    winNativeCursorHint: 'On Windows, your arrow automatically becomes the toy (no double cursor).',
    labelHotkey: 'Quick Toggle Shortcut',
    labelRunAtStartup: 'Launch at startup',
    labelToyColor: 'Toy color',
    labelPetSize: 'Pet size',
    labelToySize: 'Toy size',
    labelToyFollowDistance: 'Distance to toy',
    labelApproachToyOnIdle: 'Approach toy when idle',
    labelFollowSpeed: 'Follow speed',
    labelOpacity: 'Opacity',
    labelIdleStyle: 'When idle',
    idlePlayful: 'Playful',
    idleCalm: 'Calm',
    idleAwake: 'Stay awake (no sleep)',
    labelDustPuffs: 'Running dust puffs',
    labelShowBubbles: 'Speech bubbles (Woof! / Zzz)',
    labelSoundEnabled: 'Soft puppy bark',
    labelSoundVolume: 'Volume',
    btnTestSound: 'Test',
    labelCustomSound: 'Custom bark sound',
    btnChooseAudio: 'Choose audio file',
    customSoundDefault: 'Default',
    btnResetCustomSoundTitle: 'Reset',
    customSoundError: 'Max 1.5 MB (.mp3, .wav, .ogg)',
    previewTitle: 'Live Interactive Preview',
    previewHint: 'Move, left/right-click, scroll wheel (Roll) or shake mouse (Spin)',
    previewBtnA: 'Test Click A',
    previewBtnB: 'Test Click B',
    previewReset: 'Reset',
    previewClicks: (n: number) => `Clicks: ${n}`,
    statusChewing: 'Chewing bone',
    statusPlayingToy: 'Playing with toy',
    tricksTitle: 'All 16 Pup Tricks',
    tricksHint: 'Pick any trick and compass direction to inspect every angle',
    btnPlay: '▶ Paused',
    btnPause: '❚❚ Playing',
    btnShowBones: 'Show skeleton',
    actions: {
      idle: 'Idle',
      walk: 'Walk',
      run: 'Run',
      sit: 'Sit',
      loading: 'Tail Chase',
      lieDown: 'Lie Down',
      sleep: 'Sleep',
      wakeUp: 'Wake Up',
      leftPaw: 'Left Paw',
      rightPaw: 'Right Paw',
      bothPaws: 'Both Paws',
      spin: 'Spin & Shake',
      pant: 'Pant & Wag',
      stretch: 'Play Stretch',
      bark: 'Bark',
      roll: 'Roll',
    },
  },
};
