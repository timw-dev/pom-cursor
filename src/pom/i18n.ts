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
  customSoundDefault: string;
  customSoundError: string;
  previewTitle: string;
  previewHint: string;
  previewBtnA: string;
  previewBtnB: string;
  previewReset: string;
  previewClicks: (n: number) => string;
  statusChewing: string;
  statusPlayingToy: string;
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
  presetFocus: string;
  presetPlayful: string;
  presetSquad: string;
  soundFreqLabel: string;
  soundFreqOff: string;
  soundFreqLow: string;
  soundFreqNormal: string;
  soundFreqHigh: string;
  secSquad: string;
  squadPrimaryBadge: string;
  btnEditPet: string;
  btnEditPackTitle: string;
  btnAddExtraPet: string;
  squad3dHint: string;
  squadEmptyHint: string;
  squadModeWander: string;
  squadModeCursor: string;
  squadPackLabel: string;
  squadSizeLabel: string;
  packBarLabel: string;
  packDefaultName: string;
  btnCreatePet: string;
  btnRenamePet: string;
  btnDeletePet: string;
  btnOpenPackDir: string;
  btnReloadPack: string;
  btnUseAsPrimary: string;
  newPetPlaceholder: string;
  renameNamePlaceholder: string;
  renameSpeciesPlaceholder: string;
  btnConfirmCreate: string;
  btnSave: string;
  btnCancel: string;
  promptDescLabel: string;
  promptDescDefault: string;
  btnCopyPrompt: string;
  btnCopiedPrompt: string;
  btnSliceSheet: string;
  sliceSuccessMsg: (n: number) => string;
  sliceErrorMsg: string;
  actionSoundToggleLabel: string;
  studioRender2d: string;
  studioRender3d: string;
  studioShowBones: string;
  studio3dSlotsNote: string;
  studioReloadSuccess: string;
  studioImportBrowserError: string;
  studioActions: Record<StudioActionId, StudioActionCopy>;
}

export const UI_STRINGS: Record<Lang, UiStrings> = {
  vi: {
    appTitle: 'Pom Cursor',
    tabSettings: 'Cài đặt',
    tabCustom: 'Thú cưng',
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
    customSoundDefault: 'Mặc định',
    customSoundError: 'File tối đa 1.5 MB (.mp3, .wav, .ogg)',
    previewTitle: 'Xem trước trực tiếp',
    previewHint: 'Di chuyển, bấm trái/phải, cuộn chuột (Lăn) hoặc lắc nhanh (Xoay)',
    previewBtnA: 'Thử bấm A',
    previewBtnB: 'Thử bấm B',
    previewReset: 'Đặt lại',
    previewClicks: (n: number) => `Đã bấm: ${n}`,
    statusChewing: 'Đang gặm xương',
    statusPlayingToy: 'Đang vờn đồ chơi',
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
    customTitle: 'Thú cưng',
    customIntro: 'Xem mọi góc nhìn 2D/3D, tùy biến khung ảnh, âm thanh hoặc nhập/xuất gói .petpack',
    btnImportPack: 'Nhập .petpack',
    btnExportPack: 'Xuất .petpack',
    btnResetAllCustom: 'Khôi phục',
    btnChooseImage: 'Chọn ảnh',
    btnResetPoseTitle: 'Khôi phục mặc định',
    customAudioTitle: 'Âm thanh tương tác riêng',
    customYipLabel: 'Tiếng mừng / Vuốt ve',
    customYawnLabel: 'Tiếng ngáp',
    btnChooseFile: 'Chọn file',
    customAudioConfigured: 'Đã chọn',
    customImageError: 'Ảnh không hợp lệ hoặc quá dung lượng cho phép',
    customPackError: 'File gói thú cưng (.petpack / .json) không hợp lệ',
    customPoseLabels: {
      sit_se: 'Ngồi ngoan',
      run_e_1: 'Chạy bước 1',
      run_e_2: 'Chạy bước 2',
      run_e_3: 'Chạy bước 3',
      climb_1: 'Leo bước 1',
      climb_2: 'Leo bước 2',
      climb_3: 'Leo bước 3',
      sleep: 'Ngủ say',
      sleep_2: 'Ngủ thở',
      stretch: 'Nằm dài',
      bark: 'Sủa vui 1',
      bark_2: 'Sủa vui 2',
      paw_left: 'Vẫy chân trái',
      paw_right: 'Vẫy chân phải',
      sit_neat: 'Ngồi chụm chân',
      paw_both: 'Giơ hai chân',
      roll: 'Lộn nhào',
      pant: 'Thè lưỡi vui',
      wake_1: 'Ngáp thức giấc',
      wake_2: 'Vươn mình dậy',
      carried_1: 'Bị bế 1',
      carried_2: 'Bị bế 2',
      carried_3: 'Bị bế 3',
      fall_1: 'Rơi 1',
      fall_2: 'Rơi 2',
      peek_1: 'Ngó 1',
      peek_2: 'Ngó 2',
      pet_happy_1: 'Vuốt ve 1',
      pet_happy_2: 'Vuốt ve 2',
      pet_happy_3: 'Vuốt ve 3',
      remind_1: 'Nhắc nghỉ 1',
      remind_2: 'Nhắc nghỉ 2',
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
    presetFocus: 'Tập trung làm việc',
    presetPlayful: 'Đuổi chuột vui vẻ',
    presetSquad: 'Nuôi đàn 2 bé',
    soundFreqLabel: 'Tần suất tự phát',
    soundFreqOff: 'Tắt tự phát',
    soundFreqLow: 'Ít',
    soundFreqNormal: 'Vừa',
    soundFreqHigh: 'Nhiều',
    secSquad: 'Đàn thú cưng',
    squadPrimaryBadge: 'Bé chính',
    btnEditPet: '✏️ Sửa',
    btnEditPackTitle: 'Sửa bộ Pet này',
    btnAddExtraPet: '+ Thêm bé chơi cùng',
    squad3dHint: 'Đàn thú cưng chỉ hoạt động ở chế độ Cún 2D để giữ 60 FPS mượt mà.',
    squadEmptyHint: 'Chưa có bé phụ nào — bấm "+ Thêm bé chơi cùng" để nuôi tối đa 5 bé trên màn hình.',
    squadModeWander: 'Tự chơi',
    squadModeCursor: 'Đuổi trỏ',
    squadPackLabel: 'Bộ Pet',
    squadSizeLabel: 'Cỡ',
    packBarLabel: 'Bộ Pet đang sửa',
    packDefaultName: 'Pom mặc định',
    btnCreatePet: '+ Mới',
    btnRenamePet: 'Đổi tên',
    btnDeletePet: 'Xóa',
    btnOpenPackDir: 'Mở thư mục',
    btnReloadPack: 'Tải lại',
    btnUseAsPrimary: 'Đặt làm Bé chính',
    newPetPlaceholder: 'Tên bé cún mới (vd: Corgi Vàng)...',
    renameNamePlaceholder: 'Tên thú cưng mới...',
    renameSpeciesPlaceholder: 'Mô tả ngắn cho Prompt AI...',
    btnConfirmCreate: 'Tạo',
    btnSave: 'Lưu',
    btnCancel: 'Huỷ',
    promptDescLabel: 'Mô tả Pet cho Prompt AI',
    promptDescDefault: 'Black & Tan Pomeranian chibi dog',
    btnCopyPrompt: 'Copy Prompt AI',
    btnCopiedPrompt: 'Đã copy!',
    btnSliceSheet: 'Cắt ảnh gộp',
    sliceSuccessMsg: (n: number) => `Đã cắt & làm sạch ${n} khung hình!`,
    sliceErrorMsg: 'Không thể tách nền từ ảnh gộp này. Hãy thử ảnh rõ nét trên nền sáng đồng nhất.',
    actionSoundToggleLabel: 'Phát tiếng ở hành động này',
    studioRender2d: '2D',
    studioRender3d: '3D',
    studioShowBones: 'Xương 3D',
    studio3dSlotsNote: 'Đang xem Cún 3D — khung ảnh bên dưới áp dụng cho chế độ Cún 2D.',
    studioReloadSuccess: 'Đã tải lại ảnh & âm thanh từ thư mục.',
    studioImportBrowserError: 'File .petpack chỉ hỗ trợ trên ứng dụng desktop; trên trình duyệt hãy dùng .json.',
    studioActions: {
      run: {
        title: 'Chạy & Đi bộ',
        recipe: 'Lặp 3 khung 1→2→3→2 khi chạy nhảy và đi bộ',
        frameLabels: ['Chạy 1', 'Chạy 2', 'Chạy 3'],
      },
      climb: {
        title: 'Leo cạnh cửa sổ',
        recipe: 'Bám cạnh cửa sổ cao 3 khung 1→2→3→2 (mượn dáng chạy nghiêng nếu chưa nạp)',
        frameLabels: ['Leo 1', 'Leo 2', 'Leo 3'],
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
        recipe: 'Thở chậm thư thái (tùy chọn 2 khung hít thở) kèm bong bóng Zzz',
        frameLabels: ['Ngủ 1', 'Ngủ 2'],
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
        recipe: 'Bật nhảy (tùy chọn 2 khung) kèm bong bóng Woof! và âm thanh sủa riêng',
        frameLabels: ['Sủa 1', 'Sủa 2'],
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
        recipe: 'Đung đưa 3 khung khi kéo bằng Găng tay (mượn giơ 2 chân nếu chưa nạp)',
        frameLabels: ['Bị bế 1', 'Bị bế 2', 'Bị bế 3'],
      },
      fall: {
        title: 'Rơi từ trên cao',
        recipe: 'Chơi 2 khung nghiêng người khi rơi xuống (mượn nằm dài nếu chưa nạp)',
        frameLabels: ['Rơi 1', 'Rơi 2'],
      },
      peek: {
        title: 'Nấp mép / Ngó trộm',
        recipe: 'Ngó nghiêng 2 khung từ mép màn hình (mượn ngồi chụm chân nếu chưa nạp)',
        frameLabels: ['Ngó 1', 'Ngó 2'],
      },
      petHappy: {
        title: 'Vuốt ve thích thú',
        recipe: 'Nhún nhảy 3 khung vui vẻ khi xoa đầu bằng Găng tay (mượn thè lưỡi nếu chưa nạp)',
        frameLabels: ['Mừng 1', 'Mừng 2', 'Mừng 3'],
      },
      remind: {
        title: 'Nhắc nghỉ ngơi',
        recipe: 'Bật dậy 2 khung nhắc uống nước định kỳ (mượn giơ 2 chân / sủa nếu chưa nạp)',
        frameLabels: ['Nhắc 1', 'Nhắc 2'],
      },
    },
  },
  en: {
    appTitle: 'Pom Cursor',
    tabSettings: 'Settings',
    tabCustom: 'Pet Studio',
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
    customSoundDefault: 'Default',
    customSoundError: 'Max 1.5 MB (.mp3, .wav, .ogg)',
    previewTitle: 'Live Interactive Preview',
    previewHint: 'Move, left/right-click, scroll wheel (Roll) or shake mouse (Spin)',
    previewBtnA: 'Test Click A',
    previewBtnB: 'Test Click B',
    previewReset: 'Reset',
    previewClicks: (n: number) => `Clicks: ${n}`,
    statusChewing: 'Chewing bone',
    statusPlayingToy: 'Playing with toy',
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
    customTitle: 'Pet Studio',
    customIntro: 'Inspect 2D/3D poses at all angles, customize frames & audio, or import/export .petpack files',
    btnImportPack: 'Import .petpack',
    btnExportPack: 'Export .petpack',
    btnResetAllCustom: 'Reset All',
    btnChooseImage: 'Choose image',
    btnResetPoseTitle: 'Reset to default',
    customAudioTitle: 'Custom interaction audio',
    customYipLabel: 'Happy yip / Pet sound',
    customYawnLabel: 'Yawn sound',
    btnChooseFile: 'Choose file',
    customAudioConfigured: 'Custom',
    customImageError: 'Invalid image or file exceeds size limit',
    customPackError: 'Invalid pet pack (.petpack / .json) file',
    customPoseLabels: {
      sit_se: 'Sitting',
      run_e_1: 'Run Step 1',
      run_e_2: 'Run Step 2',
      run_e_3: 'Run Step 3',
      climb_1: 'Climb Step 1',
      climb_2: 'Climb Step 2',
      climb_3: 'Climb Step 3',
      sleep: 'Sleeping',
      sleep_2: 'Sleep Breath',
      stretch: 'Lying Stretch',
      bark: 'Barking 1',
      bark_2: 'Barking 2',
      paw_left: 'Left Paw',
      paw_right: 'Right Paw',
      sit_neat: 'Neat Sit',
      paw_both: 'Both Paws Up',
      roll: 'Rolling',
      pant: 'Happy Pant',
      wake_1: 'Yawning',
      wake_2: 'Waking Up',
      carried_1: 'Carried 1',
      carried_2: 'Carried 2',
      carried_3: 'Carried 3',
      fall_1: 'Falling 1',
      fall_2: 'Falling 2',
      peek_1: 'Peeking 1',
      peek_2: 'Peeking 2',
      pet_happy_1: 'Happy Petted 1',
      pet_happy_2: 'Happy Petted 2',
      pet_happy_3: 'Happy Petted 3',
      remind_1: 'Remind 1',
      remind_2: 'Remind 2',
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
    presetFocus: 'Focus Work',
    presetPlayful: 'Playful Chase',
    presetSquad: '2-Pup Squad',
    soundFreqLabel: 'Auto sound rate',
    soundFreqOff: 'Off',
    soundFreqLow: 'Low',
    soundFreqNormal: 'Normal',
    soundFreqHigh: 'High',
    secSquad: 'Pet Squad',
    squadPrimaryBadge: 'Main Pup',
    btnEditPet: '✏️ Edit',
    btnEditPackTitle: 'Edit this pet pack',
    btnAddExtraPet: '+ Add companion pup',
    squad3dHint: 'Pet Squad runs in 2D Pup mode to keep animations at a smooth 60 FPS.',
    squadEmptyHint: 'No extra pups yet — click "+ Add companion pup" to run up to 5 pets on screen.',
    squadModeWander: 'Wander',
    squadModeCursor: 'Chase',
    squadPackLabel: 'Pet Pack',
    squadSizeLabel: 'Size',
    packBarLabel: 'Editing Pet Pack',
    packDefaultName: 'Default Pom',
    btnCreatePet: '+ New',
    btnRenamePet: 'Rename',
    btnDeletePet: 'Delete',
    btnOpenPackDir: 'Open Folder',
    btnReloadPack: 'Reload',
    btnUseAsPrimary: 'Set as Main',
    newPetPlaceholder: 'New pet name (e.g. Golden Corgi)...',
    renameNamePlaceholder: 'New pet name...',
    renameSpeciesPlaceholder: 'Short AI Prompt description...',
    btnConfirmCreate: 'Create',
    btnSave: 'Save',
    btnCancel: 'Cancel',
    promptDescLabel: 'Pet description for AI Prompt',
    promptDescDefault: 'Black & Tan Pomeranian chibi dog',
    btnCopyPrompt: 'Copy AI Prompt',
    btnCopiedPrompt: 'Copied!',
    btnSliceSheet: 'Slice Sheet',
    sliceSuccessMsg: (n: number) => `Sliced & cleaned ${n} frames!`,
    sliceErrorMsg: 'Could not clean this sprite sheet. Try a clear sheet on a solid light background.',
    actionSoundToggleLabel: 'Play sound on this action',
    studioRender2d: '2D',
    studioRender3d: '3D',
    studioShowBones: '3D Bones',
    studio3dSlotsNote: 'Previewing 3D Pup — image frame slots below apply to 2D Pup mode.',
    studioReloadSuccess: 'Reloaded sprites & sounds from folder.',
    studioImportBrowserError: '.petpack binary import is only available in the desktop app; use .json in browser.',
    studioActions: {
      run: {
        title: 'Run & Walk',
        recipe: 'Ping-pongs 3 frames 1→2→3→2 while running or walking',
        frameLabels: ['Run 1', 'Run 2', 'Run 3'],
      },
      climb: {
        title: 'Window Climb',
        recipe: 'Climbs tall edges in 3 frames 1→2→3→2 (tilts run frames until uploaded)',
        frameLabels: ['Climb 1', 'Climb 2', 'Climb 3'],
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
        recipe: 'Calm breathing loop (optional 2nd frame) with floating Zzz bubbles',
        frameLabels: ['Sleep 1', 'Sleep 2'],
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
        recipe: 'Quick hop (optional 2nd frame) with Woof! bubble and custom bark sound',
        frameLabels: ['Bark 1', 'Bark 2'],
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
        recipe: 'Sways in 3 frames while dragged by Glove (falls back to both paws)',
        frameLabels: ['Carried 1', 'Carried 2', 'Carried 3'],
      },
      fall: {
        title: 'Falling',
        recipe: '2-frame mid-air drop tilt (falls back to stretch)',
        frameLabels: ['Falling 1', 'Falling 2'],
      },
      peek: {
        title: 'Peeking',
        recipe: '2-frame peek from screen edges (falls back to neat sit)',
        frameLabels: ['Peeking 1', 'Peeking 2'],
      },
      petHappy: {
        title: 'Happy Petted',
        recipe: '3-frame joyful hop when head-petted with Glove (falls back to pant + custom yip)',
        frameLabels: ['Happy 1', 'Happy 2', 'Happy 3'],
      },
      remind: {
        title: 'Break Reminder',
        recipe: '2-frame perked hop for water & eye breaks (falls back to paws/bark)',
        frameLabels: ['Remind 1', 'Remind 2'],
      },
    },
  },
};
