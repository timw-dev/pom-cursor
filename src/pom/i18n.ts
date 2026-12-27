import type { ActionId } from './boneTypes';

export type Lang = 'vi' | 'en';

export type StudioGroup = 'all' | 'move' | 'rest' | 'interact' | 'wander';
export type StudioActionId =
  | 'run'
  | 'climb'
  | 'roll'
  | 'sit'
  | 'pant'
  | 'lieDown'
  | 'sleep'
  | 'wakeUp'
  | 'stretch'
  | 'bark'
  | 'leftPaw'
  | 'rightPaw'
  | 'bothPaws'
  | 'carried'
  | 'fall'
  | 'peek'
  | 'petHappy'
  | 'remind';

export interface StudioActionCopy {
  title: string;
  recipe: string;
  frameLabels: string[];
}

export interface UiStrings {
  appTitle: string;
  tabSettings: string;
  tabTricks: string;
  tabCustom: string;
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
  wanderReactionLabel: string;
  reactFade: string;
  reactFlee: string;
  reactWatch: string;
  wanderAvoidLabel: string;
  windowPerchLabel: string;
  sandboxHint: string;
  reminderLabel: string;
  reminderIntervalLabel: string;
  reminderUnitMin: string;
  reminderBubble: string;
  ctxPet: string;
  ctxBark: string;
  ctxCycleTool: string;
  ctxSwitchMode: string;
  ctxSettings: string;
  ctxHide: string;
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
  customTitle: string;
  customIntro: string;
  btnImportPack: string;
  btnExportPack: string;
  btnResetAllCustom: string;
  btnChooseImage: string;
  btnResetPoseTitle: string;
  customAudioTitle: string;
  customYipLabel: string;
  customYawnLabel: string;
  btnChooseFile: string;
  customAudioConfigured: string;
  customImageError: string;
  customPackError: string;
  customPoseLabels: Record<string, string>;
  studioGroups: Record<StudioGroup, string>;
  studioSearchPlaceholder: string;
  studioStatusReady: string;
  studioStatusFallback: string;
  studioStatusCustom: string;
  studioFrameCount: (n: number) => string;
  studioEmptyList: string;
  studioPrevActionTitle: string;
  studioNextActionTitle: string;
  customBarkLabel: string;
  customPantLabel: string;
  studioActions: Record<StudioActionId, StudioActionCopy>;
}

export const UI_STRINGS: Record<Lang, UiStrings> = {
  vi: {
    appTitle: 'Pom Cursor',
    tabSettings: 'Cài đặt',
    tabTricks: 'Hành động',
    tabCustom: 'Tùy biến Pet',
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
    wanderReactionLabel: 'Khi chuột chạm gần',
    reactFade: 'Mờ xuyên thấu',
    reactFlee: 'Chạy né đi',
    reactWatch: 'Ngồi nhìn theo',
    wanderAvoidLabel: 'Khoảng cách mờ / né',
    windowPerchLabel: 'Đậu lên nóc cửa sổ',
    sandboxHint: 'Kéo hoặc lắc thanh cửa sổ giả lập để thử đậu nóc & rơi lăn; chọn Găng tay để bế cún.',
    reminderLabel: 'Nhắc nghỉ ngơi & uống nước',
    reminderIntervalLabel: 'Chu kỳ nhắc',
    reminderUnitMin: 'phút',
    reminderBubble: 'Uống nước & nghỉ mắt nhé! 💧',
    ctxPet: 'Vuốt ve ♥',
    ctxBark: 'Sủa (Woof!)',
    ctxCycleTool: 'Đổi dụng cụ',
    ctxSwitchMode: 'Đổi chế độ (Đuổi trỏ ↔ Tự chơi)',
    ctxSettings: 'Mở Cài đặt',
    ctxHide: 'Ẩn tạm',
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
    customTitle: 'Tùy biến Pet',
    customIntro: 'Chọn từng hành động để xem chuyển động trực tiếp, thay khung ảnh hoặc âm thanh riêng',
    btnImportPack: 'Nhập .json',
    btnExportPack: 'Xuất .json',
    btnResetAllCustom: 'Khôi phục',
    btnChooseImage: 'Chọn ảnh',
    btnResetPoseTitle: 'Khôi phục mặc định',
    customAudioTitle: 'Âm thanh tương tác riêng',
    customYipLabel: 'Tiếng mừng / Vuốt ve',
    customYawnLabel: 'Tiếng ngáp',
    btnChooseFile: 'Chọn file',
    customAudioConfigured: 'Đã chọn',
    customImageError: 'Ảnh không hợp lệ hoặc quá dung lượng cho phép',
    customPackError: 'File bộ tùy biến (.json) không hợp lệ',
    customPoseLabels: {
      sit_se: 'Ngồi ngoan',
      run_e_1: 'Chạy bước 1',
      run_e_2: 'Chạy bước 2',
      run_e_3: 'Chạy bước 3',
      climb_1: 'Leo bước 1',
      climb_2: 'Leo bước 2',
      sleep: 'Ngủ say',
      stretch: 'Nằm dài',
      bark: 'Sủa vui',
      paw_left: 'Vẫy chân trái',
      paw_right: 'Vẫy chân phải',
      sit_neat: 'Ngồi chụm chân',
      paw_both: 'Giơ hai chân',
      roll: 'Lộn nhào',
      pant: 'Thè lưỡi vui',
      wake_1: 'Ngáp thức giấc',
      wake_2: 'Vươn mình dậy',
      carried: 'Được bế lơ lửng',
      fall: 'Rơi lơ lửng',
      peek: 'Ngó nghiêng',
      pet_happy: 'Mừng khi vuốt ve',
      remind: 'Nhắc nghỉ ngơi',
    },
    studioGroups: {
      all: 'Tất cả',
      move: 'Di chuyển',
      rest: 'Nghỉ ngơi',
      interact: 'Tương tác',
      wander: 'Tự chơi',
    },
    studioSearchPlaceholder: 'Tìm hành động...',
    studioStatusReady: 'Đủ ảnh gốc',
    studioStatusFallback: 'Đang mượn tạm',
    studioStatusCustom: 'Đã tùy biến',
    studioFrameCount: (n: number) => `${n} khung`,
    studioEmptyList: 'Không tìm thấy hành động phù hợp',
    studioPrevActionTitle: 'Hành động trước',
    studioNextActionTitle: 'Hành động tiếp',
    customBarkLabel: 'Âm thanh sủa riêng',
    customPantLabel: 'Tiếng thở nhẹ (mặc định)',
    studioActions: {
      run: {
        title: 'Chạy & Đi bộ',
        recipe: 'Lặp 3 khung 1→2→3→2 khi chạy nhảy và đi bộ',
        frameLabels: ['Chạy 1', 'Chạy 2', 'Chạy 3'],
      },
      climb: {
        title: 'Leo cạnh cửa sổ',
        recipe: 'Bám cạnh cửa sổ cao (mượn dáng chạy nghiêng nếu chưa nạp)',
        frameLabels: ['Leo 1', 'Leo 2'],
      },
      roll: {
        title: 'Cuộn tròn lăn',
        recipe: 'Xoay tròn quanh tâm khi cuộn chuột hoặc rơi lăn',
        frameLabels: ['Cuộn lăn'],
      },
      sit: {
        title: 'Ngồi ngoan',
        recipe: 'Xoay đều 3 góc ngồi Đông Nam, Nam và Đông khi đứng yên',
        frameLabels: ['Ngồi SE', 'Ngồi S', 'Ngồi E'],
      },
      pant: {
        title: 'Đứng thở / Thè lưỡi',
        recipe: 'Nhún thở nhịp nhàng kèm tiếng thở nhẹ mặc định',
        frameLabels: ['Thè lưỡi'],
      },
      lieDown: {
        title: 'Nằm nghỉ',
        recipe: 'Nằm dài thư giãn và thở chậm trước khi ngủ',
        frameLabels: ['Nằm dài'],
      },
      sleep: {
        title: 'Ngủ',
        recipe: 'Thở chậm thư thái kèm bong bóng Zzz khi đứng yên lâu',
        frameLabels: ['Ngủ say'],
      },
      wakeUp: {
        title: 'Thức dậy 2 nhịp',
        recipe: 'Chuyển 2 khung Ngáp → Dụi mắt bật dậy kèm âm thanh ngáp',
        frameLabels: ['Ngáp', 'Bật dậy'],
      },
      stretch: {
        title: 'Vươn vai',
        recipe: 'Vươn nhẹ hai chân trước khi thư giãn',
        frameLabels: ['Vươn vai'],
      },
      bark: {
        title: 'Sủa',
        recipe: 'Bật nhảy kèm bong bóng Woof! và âm thanh sủa riêng',
        frameLabels: ['Sủa vui'],
      },
      leftPaw: {
        title: 'Giơ chân trái',
        recipe: 'Vẫy chân trái chào khi bấm chuột trái',
        frameLabels: ['Chân trái'],
      },
      rightPaw: {
        title: 'Giơ chân phải',
        recipe: 'Vẫy chân phải khi bấm chuột phải',
        frameLabels: ['Chân phải'],
      },
      bothPaws: {
        title: 'Chụm 2 chân',
        recipe: 'Ngồi chụm hai chân trước nhún nhẹ khi bấm chuột giữa',
        frameLabels: ['Chụm chân'],
      },
      carried: {
        title: 'Bị bế lủng lẳng',
        recipe: 'Đung đưa lơ lửng khi kéo bằng Găng tay (mượn giơ 2 chân nếu chưa nạp)',
        frameLabels: ['Bị bế'],
      },
      fall: {
        title: 'Rơi từ trên cao',
        recipe: 'Nghiêng người khi rơi xuống (mượn nằm dài nếu chưa nạp)',
        frameLabels: ['Đang rơi'],
      },
      peek: {
        title: 'Nấp mép / Ngó trộm',
        recipe: 'Ngó nghiêng từ mép màn hình (mượn ngồi chụm chân nếu chưa nạp)',
        frameLabels: ['Ngó trộm'],
      },
      petHappy: {
        title: 'Vuốt ve thích thú',
        recipe: 'Nhún nhảy vui vẻ khi xoa đầu bằng Găng tay (mượn thè lưỡi nếu chưa nạp)',
        frameLabels: ['Thích thú'],
      },
      remind: {
        title: 'Nhắc nghỉ ngơi',
        recipe: 'Bật dậy nhắc uống nước định kỳ (mượn giơ 2 chân / sủa nếu chưa nạp)',
        frameLabels: ['Nhắc nghỉ'],
      },
    },
  },
  en: {
    appTitle: 'Pom Cursor',
    tabSettings: 'Settings',
    tabTricks: 'Tricks',
    tabCustom: 'Custom Pet',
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
    wanderReactionLabel: 'Near cursor behavior',
    reactFade: 'Ghost fade',
    reactFlee: 'Run away',
    reactWatch: 'Just watch',
    wanderAvoidLabel: 'Fade / flee radius',
    windowPerchLabel: 'Perch on window top',
    sandboxHint: 'Drag or shake the mock window bar to test perching & tumble; use Glove to pick up.',
    reminderLabel: 'Break & water reminder',
    reminderIntervalLabel: 'Reminder interval',
    reminderUnitMin: 'min',
    reminderBubble: 'Water & eye break! 💧',
    ctxPet: 'Pet ♥',
    ctxBark: 'Bark (Woof!)',
    ctxCycleTool: 'Switch tool',
    ctxSwitchMode: 'Switch mode (Follow ↔ Wander)',
    ctxSettings: 'Open Settings',
    ctxHide: 'Hide pet',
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
    customTitle: 'Custom Pet',
    customIntro: 'Inspect live actions, customize animation frames, or import/export a full pack',
    btnImportPack: 'Import .json',
    btnExportPack: 'Export .json',
    btnResetAllCustom: 'Reset All',
    btnChooseImage: 'Choose image',
    btnResetPoseTitle: 'Reset to default',
    customAudioTitle: 'Custom interaction audio',
    customYipLabel: 'Happy yip / Pet sound',
    customYawnLabel: 'Yawn sound',
    btnChooseFile: 'Choose file',
    customAudioConfigured: 'Custom',
    customImageError: 'Invalid image or file exceeds size limit',
    customPackError: 'Invalid custom pack (.json) file',
    customPoseLabels: {
      sit_se: 'Sitting',
      run_e_1: 'Run Step 1',
      run_e_2: 'Run Step 2',
      run_e_3: 'Run Step 3',
      climb_1: 'Climb Step 1',
      climb_2: 'Climb Step 2',
      sleep: 'Sleeping',
      stretch: 'Lying Stretch',
      bark: 'Barking',
      paw_left: 'Left Paw',
      paw_right: 'Right Paw',
      sit_neat: 'Neat Sit',
      paw_both: 'Both Paws Up',
      roll: 'Rolling',
      pant: 'Happy Pant',
      wake_1: 'Yawning',
      wake_2: 'Waking Up',
      carried: 'Carried',
      fall: 'Falling',
      peek: 'Peeking',
      pet_happy: 'Happy Petted',
      remind: 'Break Reminder',
    },
    studioGroups: {
      all: 'All',
      move: 'Move',
      rest: 'Rest',
      interact: 'Interact',
      wander: 'Wander',
    },
    studioSearchPlaceholder: 'Search actions...',
    studioStatusReady: 'Ready',
    studioStatusFallback: 'Using fallback',
    studioStatusCustom: 'Customized',
    studioFrameCount: (n: number) => `${n} ${n === 1 ? 'frame' : 'frames'}`,
    studioEmptyList: 'No matching actions',
    studioPrevActionTitle: 'Previous action',
    studioNextActionTitle: 'Next action',
    customBarkLabel: 'Custom bark sound',
    customPantLabel: 'Built-in pant sound',
    studioActions: {
      run: {
        title: 'Run & Walk',
        recipe: 'Ping-pongs 3 frames 1→2→3→2 while running or walking',
        frameLabels: ['Run 1', 'Run 2', 'Run 3'],
      },
      climb: {
        title: 'Window Climb',
        recipe: 'Climbs tall window edges (tilts run frames until uploaded)',
        frameLabels: ['Climb 1', 'Climb 2'],
      },
      roll: {
        title: 'Roll',
        recipe: 'Spins around center on scroll wheel or tumble',
        frameLabels: ['Roll'],
      },
      sit: {
        title: 'Sit',
        recipe: 'Cycles SE, S, and E sitting angles while resting',
        frameLabels: ['Sit SE', 'Sit S', 'Sit E'],
      },
      pant: {
        title: 'Pant & Wag',
        recipe: 'Bouncy breathing loop with soft built-in pant audio',
        frameLabels: ['Pant'],
      },
      lieDown: {
        title: 'Lie Down',
        recipe: 'Relaxes flat with slow breathing before sleeping',
        frameLabels: ['Lie Down'],
      },
      sleep: {
        title: 'Sleep',
        recipe: 'Calm breathing loop with floating Zzz bubbles',
        frameLabels: ['Sleep'],
      },
      wakeUp: {
        title: 'Wake Up',
        recipe: '2-frame Yawn → Perked hop with optional yawn audio',
        frameLabels: ['Yawn', 'Wake Up'],
      },
      stretch: {
        title: 'Stretch',
        recipe: 'Reaches both front paws upward to stretch',
        frameLabels: ['Stretch'],
      },
      bark: {
        title: 'Bark',
        recipe: 'Quick hop with Woof! bubble and custom bark sound',
        frameLabels: ['Bark'],
      },
      leftPaw: {
        title: 'Left Paw',
        recipe: 'Waves left paw on left mouse click',
        frameLabels: ['Left Paw'],
      },
      rightPaw: {
        title: 'Right Paw',
        recipe: 'Waves right paw on right mouse click',
        frameLabels: ['Right Paw'],
      },
      bothPaws: {
        title: 'Both Paws',
        recipe: 'Neat two-paw bounce on middle mouse click',
        frameLabels: ['Both Paws'],
      },
      carried: {
        title: 'Carried',
        recipe: 'Sways gently while dragged by Glove (falls back to both paws)',
        frameLabels: ['Carried'],
      },
      fall: {
        title: 'Falling',
        recipe: 'Tilts downward during mid-air drop (falls back to stretch)',
        frameLabels: ['Falling'],
      },
      peek: {
        title: 'Peeking',
        recipe: 'Peeks from screen edges (falls back to neat sit)',
        frameLabels: ['Peeking'],
      },
      petHappy: {
        title: 'Happy Petted',
        recipe: 'Joyful hop when head-petted with Glove (falls back to pant + custom yip)',
        frameLabels: ['Happy Petted'],
      },
      remind: {
        title: 'Break Reminder',
        recipe: 'Perks up for periodic water & eye breaks (falls back to paws/bark)',
        frameLabels: ['Remind'],
      },
    },
  },
};
