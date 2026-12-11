/* i18n.js — Gram Edge Farm mini-app languages (7):
 *   English (default), Arabic, Russian, Spanish, Hindi, Chinese, Bengali.
 *
 * Scope: the MINI APP UI only (index.html). Bot messages, admin panel and
 * server logs stay English on purpose.
 *
 * HOW IT WORKS (so index.html did not have to be rewritten):
 *   • The app keeps writing plain English text into the DOM, exactly as before.
 *   • This file watches the DOM (MutationObserver) and swaps every English
 *     text node / placeholder / title / aria-label for its translation from the
 *     DICTIONARY below. English is the "source" language: the original text is
 *     remembered per node, so switching language (or back to English) always
 *     re-translates from the English source.
 *   • Dictionary KEYS are the exact English strings. A key may contain numbered
 *     placeholders {0} {1} … for dynamic parts, e.g.
 *         'Day {0} of {1}'  →  'Día {0} de {1}'
 *     Numbers, names etc. are captured and copied through.
 *   • To translate a NEW piece of UI text: add ONE line to DICTIONARY with the
 *     English text followed by ru, ar, es, hi, zh, bn. Text with no entry
 *     simply stays English.
 *
 *   window.i18n.lang()          current language code ('en' | 'ru' | 'ar' | 'es' | 'hi' | 'zh' | 'bn')
 *   window.i18n.setLang(code)   switch + persist (localStorage 'gef_lang')
 *   window.i18n.t(key, ...args) translate a string from JS code (for native
 *                               popups that don't go through the DOM)
 *   window.i18n.tr(text)        translate one string, no placeholders
 *   window.i18n.onChange(cb)    call cb(code) after every language switch
 *   window.i18n.LANGS           { en:{name,short,dir,flag}, ru:{…}, … }
 *   window.i18n.missing()       debug: list visible English strings with no translation
 */
(function () {
    'use strict';

    var LANGS = {
        en: { name: 'English', short: 'EN', dir: 'ltr', flag: '🇬🇧' },
        ar: { name: 'العربية', short: 'AR', dir: 'rtl', flag: '🇸🇦' },
        ru: { name: 'Русский', short: 'RU', dir: 'ltr', flag: '🇷🇺' },
        es: { name: 'Español', short: 'ES', dir: 'ltr', flag: '🇪🇸' },
        hi: { name: 'हिन्दी', short: 'HI', dir: 'ltr', flag: '🇮🇳' },
        zh: { name: '中文', short: 'ZH', dir: 'ltr', flag: '🇨🇳' },
        bn: { name: 'বাংলা', short: 'BN', dir: 'ltr', flag: '🇧🇩' },
    };
    var STORAGE_KEY = 'gef_lang';

    // ── DICTIONARY: [English, ru, ar, es, hi, zh, bn] ──────────────────────
    var CODES = ['ru', 'ar', 'es', 'hi', 'zh', 'bn'];
    var DICTIONARY = [
        // 🎁 offerwall
        ["Task to earn", "Задания", "مهام للربح", "Tareas para ganar", "टास्क करके कमाएं", "做任务赚钱", "টাস্ক করে আয় করুন"],
        ["Watch ads to earn", "Смотри рекламу", "شاهد الإعلانات واربح", "Mira anuncios y gana", "विज्ञापन देखकर कमाएं", "看广告赚钱", "বিজ্ঞাপন দেখে আয় করুন"],
        ["You watched every ad for today.", "Вы посмотрели всю рекламу на сегодня.", "شاهدت كل الإعلانات اليوم.", "Viste todos los anuncios de hoy.", "आज के सभी विज्ञापन देख लिए।", "今天的广告都看完了。", "আজকের সব বিজ্ঞাপন দেখা হয়ে গেছে।"],
        ["Offer completed! Your reward is being added…", "Задание выполнено! Награда скоро будет начислена…", "تم إكمال العرض! تتم إضافة مكافأتك…", "¡Oferta completada! Tu recompensa se está añadiendo…", "ऑफर पूरा! आपका इनाम जोड़ा जा रहा है…", "优惠已完成！奖励正在发放…", "অফার সম্পন্ন! আপনার রিওয়ার্ড যোগ হচ্ছে…"],
        ["🎁 Offerwall Tasks", "🎁 Задания партнёров", "🎁 مهام العروض", "🎁 Tareas de ofertas", "🎁 ऑफरवॉल टास्क", "🎁 优惠墙任务", "🎁 অফারওয়াল টাস্ক"],
        ["Finish offers from our partners. Each one pays +{0} MM$ ({1}/{2} today)", "Выполняйте предложения партнёров. Каждое приносит +{0} MM$ ({1}/{2} сегодня)", "أكمل عروض شركائنا. كل عرض يمنح +{0} MM$ ({1}/{2} اليوم)", "Completa ofertas de nuestros socios. Cada una paga +{0} MM$ ({1}/{2} hoy)", "हमारे पार्टनर के ऑफर पूरे करें। हर ऑफर पर +{0} MM$ ({1}/{2} आज)", "完成合作伙伴的优惠任务，每个奖励 +{0} MM$（今日 {1}/{2}）", "আমাদের পার্টনারদের অফার শেষ করুন। প্রতিটিতে +{0} MM$ (আজ {1}/{2})"],
        ["Open Offerwall", "Открыть задания", "فتح العروض", "Abrir ofertas", "ऑफरवॉल खोलें", "打开优惠墙", "অফারওয়াল খুলুন"],
        ["Daily limit reached", "Дневной лимит достигнут", "تم بلوغ الحد اليومي", "Límite diario alcanzado", "दैनिक सीमा पूरी", "已达每日上限", "দৈনিক সীমা শেষ"],
        ["Offerwall daily limit reached.", "Дневной лимит заданий партнёров достигнут.", "تم بلوغ الحد اليومي للعروض.", "Límite diario de ofertas alcanzado.", "ऑफरवॉल की दैनिक सीमा पूरी।", "优惠墙今日已达上限。", "অফারওয়ালের দৈনিক সীমা শেষ।"],
        ["Offerwall is loading. Try again in a moment.", "Загрузка заданий. Попробуйте через секунду.", "جارٍ تحميل العروض. حاول بعد لحظة.", "Cargando ofertas. Inténtalo en un momento.", "ऑफरवॉल लोड हो रहा है। थोड़ी देर में फिर कोशिश करें।", "优惠墙加载中，请稍后再试。", "অফারওয়াল লোড হচ্ছে। একটু পরে আবার চেষ্টা করুন।"],
        ["Offerwall is not available right now.", "Задания сейчас недоступны.", "العروض غير متاحة الآن.", "Las ofertas no están disponibles ahora.", "ऑफरवॉल अभी उपलब्ध नहीं है।", "优惠墙暂不可用。", "অফারওয়াল এখন পাওয়া যাচ্ছে না।"],
        ["Reward could not be verified.", "Награду не удалось проверить.", "تعذر التحقق من المكافأة.", "No se pudo verificar la recompensa.", "रिवॉर्ड सत्यापित नहीं हो सका।", "无法验证奖励。", "রিওয়ার্ড যাচাই করা যায়নি।"],
        // 📰 what's new / dynamic withdraw texts
        ["A {0}% fee is taken from the payout. Requests are checked by an admin and paid in 3 to 48 hours.", "С выплаты удерживается комиссия {0}%. Заявки проверяет администратор, выплата занимает от 3 до 48 часов.", "تُخصم رسوم {0}% من المبلغ. يراجع المشرف الطلبات ويتم الدفع خلال 3 إلى 48 ساعة.", "Se descuenta una comisión del {0}% del pago. Un administrador revisa las solicitudes y se pagan en 3 a 48 horas.", "भुगतान से {0}% शुल्क कटता है। एडमिन अनुरोध जाँचता है और 3 से 48 घंटे में भुगतान होता है।", "将从提现中扣除 {0}% 手续费。管理员审核后将在 3 至 48 小时内支付。", "পেআউট থেকে {0}% ফি কাটা হয়। অ্যাডমিন অনুরোধ যাচাই করে ৩ থেকে ৪৮ ঘণ্টার মধ্যে পেমেন্ট দেয়।"],
        ["Min {0} MM$ · {1} farm claims first", "Мин. {0} MM$ · сначала {1} сбора с ферм", "الحد الأدنى {0} MM$ · {1} استلامات من المزرعة أولاً", "Mín. {0} MM$ · primero {1} cobros de granja", "न्यूनतम {0} MM$ · पहले {1} फार्म क्लेम", "最低 {0} MM$ · 需先领取农场 {1} 次", "সর্বনিম্ন {0} MM$ · আগে {1}বার ফার্ম ক্লেম"],
        ["Fee ({0}%)", "Комиссия ({0}%)", "الرسوم ({0}%)", "Comisión ({0}%)", "शुल्क ({0}%)", "手续费 ({0}%)", "ফি ({0}%)"],
        ["Gram Edge Farm Update", "Обновление Gram Edge Farm", "تحديث Gram Edge Farm", "Actualización de Gram Edge Farm", "Gram Edge Farm अपडेट", "Gram Edge Farm 更新", "Gram Edge Farm আপডেট"],
        ["What's new?", "Что нового?", "ما الجديد؟", "¿Qué hay de nuevo?", "नया क्या है?", "有什么新内容？", "নতুন কী আছে?"],
        ["Next ▶", "Далее ▶", "التالي ▶", "Siguiente ▶", "आगे ▶", "下一步 ▶", "পরবর্তী ▶"],
        ["Our new project: Coinly Task", "Наш новый проект: Coinly Task", "مشروعنا الجديد: Coinly Task", "Nuestro nuevo proyecto: Coinly Task", "हमारा नया प्रोजेक्ट: Coinly Task", "我们的新项目：Coinly Task", "আমাদের নতুন প্রজেক্ট: Coinly Task"],
        ["Do simple tasks, earn real USDT", "Выполняйте простые задания и зарабатывайте настоящие USDT", "أنجز مهام بسيطة واكسب USDT حقيقي", "Haz tareas simples y gana USDT reales", "आसान टास्क करें, असली USDT कमाएं", "完成简单任务，赚取真实 USDT", "সহজ টাস্ক করুন, আসল USDT আয় করুন"],
        ["Open Coinly Task", "Открыть Coinly Task", "افتح Coinly Task", "Abrir Coinly Task", "Coinly Task खोलें", "打开 Coinly Task", "Coinly Task খুলুন"],
        ["Close", "Закрыть", "إغلاق", "Cerrar", "बंद करें", "关闭", "বন্ধ করুন"],
        ["Complete easy tasks and earn rewards", "Выполняйте лёгкие задания и получайте награды", "أنجز مهامًا سهلة واكسب مكافآت", "Completa tareas fáciles y gana recompensas", "आसान टास्क पूरे करें और इनाम पाएं", "完成简单任务赢取奖励", "সহজ টাস্ক করে রিওয়ার্ড জিতুন"],
        ["Withdraw to your TonKeeper wallet", "Выводите на кошелёк TonKeeper", "اسحب إلى محفظة TonKeeper", "Retira a tu billetera TonKeeper", "अपने TonKeeper वॉलेट में निकालें", "提现到你的 TonKeeper 钱包", "আপনার TonKeeper ওয়ালেটে উইথড্র করুন"],
        ["Invite friends and earn more", "Приглашайте друзей и зарабатывайте больше", "ادعُ أصدقاءك واكسب أكثر", "Invita amigos y gana más", "दोस्तों को बुलाएं और ज्यादा कमाएं", "邀请好友赚更多", "বন্ধুদের ইনভাইট করে আরও আয় করুন"],
        // ⭐ Special Reward (Tgrass)
        ["⭐ Special Reward", "⭐ Особая награда", "⭐ مكافأة خاصة", "⭐ Recompensa especial", "⭐ स्पेशल रिवॉर्ड", "⭐ 特别奖励", "⭐ স্পেশাল রিওয়ার্ড"],
        ["{0} to {1} MM$", "от {0} до {1} MM$", "من {0} إلى {1} MM$", "de {0} a {1} MM$", "{0} से {1} MM$", "{0} 至 {1} MM$", "{0} থেকে {1} MM$"],
        ["Special tasks are not available right now. Try again later.", "Особые задания сейчас недоступны. Попробуйте позже.", "المهام الخاصة غير متاحة الآن. حاول لاحقًا.", "Las tareas especiales no están disponibles ahora. Inténtalo más tarde.", "स्पेशल टास्क अभी उपलब्ध नहीं हैं। बाद में कोशिश करें।", "特别任务暂时不可用，请稍后再试。", "স্পেশাল টাস্ক এখন পাওয়া যাচ্ছে না। পরে চেষ্টা করুন।"],
        ["Retry", "Повторить", "إعادة المحاولة", "Reintentar", "फिर कोशिश करें", "重试", "আবার চেষ্টা করুন"],
        ["Refresh", "Обновить", "تحديث", "Actualizar", "रिफ्रेश", "刷新", "রিফ্রেশ"],
        ["Daily limit reached: {0}/{1}. Come back tomorrow!", "Дневной лимит достигнут: {0}/{1}. Возвращайтесь завтра!", "تم بلوغ الحد اليومي: {0}/{1}. عد غدًا!", "Límite diario alcanzado: {0}/{1}. ¡Vuelve mañana!", "दैनिक सीमा पूरी: {0}/{1}। कल फिर आएं!", "已达每日上限：{0}/{1}。明天再来！", "দৈনিক সীমা শেষ: {0}/{1}। কাল আবার আসুন!"],
        ["No special tasks right now. Check again later.", "Сейчас нет особых заданий. Проверьте позже.", "لا توجد مهام خاصة الآن. تحقق لاحقًا.", "No hay tareas especiales ahora. Vuelve más tarde.", "अभी कोई स्पेशल टास्क नहीं है। बाद में देखें।", "暂无特别任务，请稍后查看。", "এখন কোনো স্পেশাল টাস্ক নেই। পরে দেখুন।"],
        ["Complete all sponsor tasks, then tap Check. Today {0}/{1}", "Выполните все задания спонсоров, затем нажмите «Проверить». Сегодня {0}/{1}", "أكمل جميع مهام الراعي ثم اضغط تحقق. اليوم {0}/{1}", "Completa todas las tareas del patrocinador y pulsa Comprobar. Hoy {0}/{1}", "सभी स्पॉन्सर टास्क पूरे करें, फिर Check दबाएं। आज {0}/{1}", "完成所有赞助任务后点击检查。今日 {0}/{1}", "সব স্পনসর টাস্ক শেষ করে Check চাপুন। আজ {0}/{1}"],
        ["Check ✅", "Проверить ✅", "تحقق ✅", "Comprobar ✅", "जाँचें ✅", "检查 ✅", "চেক করুন ✅"],
        ["Subscribe", "Подписаться", "اشترك", "Suscribirse", "सब्सक्राइब", "订阅", "সাবস্ক্রাইব"],
        ["Open", "Открыть", "فتح", "Abrir", "खोलें", "打开", "খুলুন"],
        ["📢 Channel {0}", "📢 Канал {0}", "📢 قناة {0}", "📢 Canal {0}", "📢 चैनल {0}", "📢 频道 {0}", "📢 চ্যানেল {0}"],
        ["🔗 Link {0}", "🔗 Ссылка {0}", "🔗 رابط {0}", "🔗 Enlace {0}", "🔗 लिंक {0}", "🔗 链接 {0}", "🔗 লিংক {0}"],
        ["🇷🇺 These sponsor tasks only work when Telegram language is Russian.", "🇷🇺 Эти задания работают только если язык Telegram — русский.", "🇷🇺 هذه المهام تعمل فقط عندما تكون لغة تيليجرام الروسية.", "🇷🇺 Estas tareas solo funcionan si el idioma de Telegram es ruso.", "🇷🇺 ये टास्क तभी काम करते हैं जब Telegram की भाषा रूसी हो।", "🇷🇺 这些任务仅在 Telegram 语言为俄语时有效。", "🇷🇺 এই টাস্কগুলো শুধু Telegram ভাষা রুশ হলে কাজ করে।"],
        ["1) Tap the button below and confirm in Telegram.", "1) Нажмите кнопку ниже и подтвердите в Telegram.", "1) اضغط الزر أدناه وأكّد في تيليجرام.", "1) Pulsa el botón de abajo y confirma en Telegram.", "1) नीचे का बटन दबाएं और Telegram में पुष्टि करें।", "1) 点击下方按钮并在 Telegram 中确认。", "১) নিচের বাটন চাপুন এবং Telegram-এ নিশ্চিত করুন।"],
        ["2) Close this app completely and open it again.", "2) Полностью закройте приложение и откройте снова.", "2) أغلق التطبيق تمامًا ثم افتحه مجددًا.", "2) Cierra la app por completo y ábrela de nuevo.", "2) ऐप पूरी तरह बंद करके फिर खोलें।", "2) 完全关闭应用后重新打开。", "২) অ্যাপ পুরোপুরি বন্ধ করে আবার খুলুন।"],
        ["3) Come back here and do the tasks. You can switch your language back later.", "3) Вернитесь сюда и выполните задания. Язык можно вернуть потом.", "3) عد إلى هنا وأنجز المهام. يمكنك إعادة اللغة لاحقًا.", "3) Vuelve aquí y haz las tareas. Luego puedes restaurar tu idioma.", "3) यहां लौटकर टास्क करें। भाषा बाद में वापस बदल सकते हैं।", "3) 回到这里完成任务。之后可以把语言改回来。", "৩) এখানে ফিরে টাস্ক করুন। পরে ভাষা আবার বদলাতে পারবেন।"],
        ["Switch Telegram to Russian", "Переключить Telegram на русский", "تحويل تيليجرام إلى الروسية", "Cambiar Telegram a ruso", "Telegram को रूसी में बदलें", "将 Telegram 切换为俄语", "Telegram রুশ ভাষায় বদলান"],
        ["Tasks not completed yet. Finish all of them first.", "Задания ещё не выполнены. Сначала выполните все.", "لم تكتمل المهام بعد. أنهِها جميعًا أولاً.", "Tareas aún no completadas. Termínalas todas primero.", "टास्क अभी पूरे नहीं हुए। पहले सभी पूरे करें।", "任务尚未完成，请先完成全部任务。", "টাস্ক এখনও শেষ হয়নি। আগে সবগুলো শেষ করুন।"],
        ["Please wait a few seconds.", "Подождите несколько секунд.", "يرجى الانتظار بضع ثوانٍ.", "Espera unos segundos.", "कृपया कुछ सेकंड रुकें।", "请等待几秒钟。", "কয়েক সেকেন্ড অপেক্ষা করুন।"],
        ["Please wait a little and tap Check again.", "Подождите немного и нажмите «Проверить» снова.", "انتظر قليلاً ثم اضغط تحقق مجددًا.", "Espera un poco y pulsa Comprobar otra vez.", "थोड़ा रुकें और फिर Check दबाएं।", "请稍等后再次点击检查。", "একটু অপেক্ষা করে আবার Check চাপুন।"],
        ["Open the card again to load the tasks.", "Откройте карточку снова, чтобы загрузить задания.", "افتح البطاقة مجددًا لتحميل المهام.", "Abre la tarjeta de nuevo para cargar las tareas.", "टास्क लोड करने के लिए कार्ड फिर खोलें।", "请重新打开此卡片以加载任务。", "টাস্ক লোড করতে কার্ডটি আবার খুলুন।"],
        ["Daily limit reached.", "Дневной лимит достигнут.", "تم بلوغ الحد اليومي.", "Límite diario alcanzado.", "दैनिक सीमा पूरी हो गई।", "已达每日上限。", "দৈনিক সীমা শেষ।"],
        ["Service is busy. Try again.", "Сервис занят. Попробуйте снова.", "الخدمة مشغولة. حاول مجددًا.", "Servicio ocupado. Inténtalo de nuevo.", "सेवा व्यस्त है। फिर कोशिश करें।", "服务繁忙，请重试。", "সার্ভিস ব্যস্ত। আবার চেষ্টা করুন।"],
        ["Something went wrong.", "Что-то пошло не так.", "حدث خطأ ما.", "Algo salió mal.", "कुछ गलत हो गया।", "出了点问题。", "কিছু সমস্যা হয়েছে।"],
        ["Connection problem. Try again.", "Проблема с соединением. Попробуйте снова.", "مشكلة في الاتصال. حاول مجددًا.", "Problema de conexión. Inténtalo de nuevo.", "कनेक्शन समस्या। फिर कोशिश करें।", "连接问题，请重试。", "সংযোগ সমস্যা। আবার চেষ্টা করুন।"],
        ["PLANT · GROW · HARVEST", "САЖАЙ · РАСТИ · СОБИРАЙ", "ازرع · انمُ · احصد", "PLANTA · CULTIVA · COSECHA", "बोओ · उगाओ · काटो", "播种 · 成长 · 收获", "বপন · বৃদ্ধি · ফসল"],
        ["LOADING", "ЗАГРУЗКА", "جارٍ التحميل", "CARGANDO", "लोड हो रहा है", "加载中", "লোড হচ্ছে"],
        ["WAKING UP SERVER", "ПРОБУЖДЕНИЕ СЕРВЕРА", "جارٍ تشغيل الخادم", "ACTIVANDO SERVIDOR", "सर्वर चालू हो रहा है", "正在唤醒服务器", "সার্ভার চালু হচ্ছে"],
        ["Hello,", "Привет,", "مرحبًا،", "¡Hola,", "नमस्ते,", "你好，", "হ্যালো,"],
        ["friend", "друг", "صديقي", "amigo", "दोस्त", "好友", "বন্ধু"],
        ["friends", "друзей", "أصدقاء", "amigos", "दोस्त", "好友", "বন্ধু"],
        ["Welcome to", "Добро пожаловать в", "مرحبًا بك في", "Bienvenido a", "स्वागत है", "欢迎来到", "স্বাগতম"],
        ["Farm every hour", "Собирайте урожай каждый час", "احصد كل ساعة", "Cultiva cada hora", "हर घंटे खेती करें", "每小时耕种", "প্রতি ঘণ্টায় চাষ করুন"],
        ["Claim MM$ again and again", "Получайте MM$ снова и снова", "اجمع MM$ مرارًا وتكرارًا", "Reclama MM$ una y otra vez", "बार-बार MM$ क्लेम करें", "一次又一次领取 MM$", "বারবার MM$ ক্লেম করুন"],
        ["Finish simple tasks", "Выполняйте простые задания", "أنجز مهام بسيطة", "Completa tareas sencillas", "आसान टास्क पूरे करें", "完成简单任务", "সহজ টাস্ক সম্পন্ন করুন"],
        ["Quick jobs, instant MM$", "Быстрые задания — мгновенные MM$", "مهام سريعة، MM$ فورًا", "Tareas rápidas, MM$ al instante", "झटपट काम, तुरंत MM$", "快速任务，即时获得 MM$", "দ্রুত কাজ, তাৎক্ষণিক MM$"],
        ["Withdraw real USDT", "Выводите настоящие USDT", "اسحب USDT حقيقية", "Retira USDT reales", "असली USDT निकालें", "提现真实 USDT", "আসল USDT উত্তোলন করুন"],
        ["Get Started", "Начать", "ابدأ الآن", "Empezar", "शुरू करें", "开始", "শুরু করুন"],
        ["Terms & Rules", "Условия и правила", "الشروط والقواعد", "Términos y reglas", "नियम और शर्तें", "条款与规则", "শর্ত ও নিয়ম"],
        ["Legitimate gaming platform.", "Честная игровая платформа.", "منصة ألعاب موثوقة.", "Plataforma de juegos legítima.", "भरोसेमंद गेमिंग प्लेटफ़ॉर्म।", "正规的游戏平台。", "বিশ্বস্ত গেমিং প্ল্যাটফর্ম।"],
        ["Gram Edge Farm is a Telegram Mini App where you watch ads, complete tasks and earn rewards.", "Gram Edge Farm — мини-приложение Telegram, где вы смотрите рекламу, выполняете задания и получаете награды.", "Gram Edge Farm تطبيق مصغّر على تيليجرام تشاهد فيه الإعلانات وتُنجز المهام وتكسب المكافآت.", "Gram Edge Farm es una Mini App de Telegram donde ves anuncios, completas tareas y ganas recompensas.", "Gram Edge Farm एक Telegram मिनी ऐप है जहाँ आप विज्ञापन देखते हैं, टास्क पूरे करते हैं और इनाम कमाते हैं।", "Gram Edge Farm 是一款 Telegram 小程序，你可以观看广告、完成任务并赚取奖励。", "Gram Edge Farm একটি Telegram মিনি অ্যাপ, যেখানে আপনি বিজ্ঞাপন দেখেন, টাস্ক সম্পন্ন করেন এবং পুরস্কার জেতেন।"],
        ["Fair play only.", "Только честная игра.", "اللعب النزيه فقط.", "Solo juego limpio.", "केवल ईमानदारी से खेलें।", "仅限公平游戏。", "শুধু ন্যায্য খেলা।"],
        ["One account per device. Exploiting bugs or using bots will result in permanent ban.", "Один аккаунт на устройство. Использование багов или ботов приведёт к вечному бану.", "حساب واحد لكل جهاز. استغلال الثغرات أو استخدام البوتات يؤدي إلى حظر دائم.", "Una cuenta por dispositivo. Explotar errores o usar bots provocará un bloqueo permanente.", "प्रति डिवाइस एक ही अकाउंट। बग का फायदा उठाने या बॉट इस्तेमाल करने पर स्थायी बैन लगेगा।", "每台设备限一个账号。利用漏洞或使用机器人将被永久封禁。", "প্রতি ডিভাইসে একটি অ্যাকাউন্ট। বাগ কাজে লাগালে বা বট ব্যবহার করলে স্থায়ীভাবে ব্যান করা হবে।"],
        ["MM$ has real value (50,000 MM$ = $1).", "MM$ имеет реальную ценность (50 000 MM$ = $1).", "لـ MM$ قيمة حقيقية (50,000 MM$ = 1$).", "MM$ tiene valor real (50.000 MM$ = $1).", "MM$ का असली मूल्य है (50,000 MM$ = $1)।", "MM$ 具有真实价值（50,000 MM$ = $1）。", "MM$ এর আসল মূল্য আছে (50,000 MM$ = $1)।"],
        ["Withdraw MM$ as USDT to your TonKeeper wallet after meeting activity requirements.", "Выводите MM$ в USDT на кошелёк TonKeeper после выполнения требований активности.", "اسحب MM$ بعملة USDT إلى محفظة TonKeeper بعد استيفاء متطلبات النشاط.", "Retira MM$ como USDT a tu billetera TonKeeper tras cumplir los requisitos de actividad.", "गतिविधि की शर्तें पूरी करने के बाद MM$ को USDT के रूप में अपने TonKeeper वॉलेट में निकालें।", "满足活跃要求后，可将 MM$ 以 USDT 形式提现到你的 TonKeeper 钱包。", "কার্যকলাপের শর্ত পূরণের পর MM$ কে USDT হিসেবে আপনার TonKeeper ওয়ালেটে উত্তোলন করুন।"],
        ["Secure withdrawals.", "Безопасные выплаты.", "سحوبات آمنة.", "Retiros seguros.", "सुरक्षित निकासी।", "安全提现。", "নিরাপদ উত্তোলন।"],
        ["All withdrawal requests are reviewed by admin within 24–48 hours to ensure platform sustainability.", "Все заявки на вывод проверяются администратором в течение 24–48 часов для устойчивости платформы.", "تتم مراجعة جميع طلبات السحب من قبل المشرف خلال 24 إلى 48 ساعة لضمان استدامة المنصة.", "Todas las solicitudes de retiro son revisadas por un administrador en 24–48 horas para garantizar la sostenibilidad de la plataforma.", "सभी निकासी अनुरोधों की जाँच एडमिन 24–48 घंटों में करता है ताकि प्लेटफ़ॉर्म टिकाऊ बना रहे।", "所有提现申请将由管理员在 24–48 小时内审核，以确保平台可持续运营。", "সব উত্তোলনের অনুরোধ প্ল্যাটফর্মের স্থায়িত্ব নিশ্চিত করতে অ্যাডমিন 24–48 ঘণ্টার মধ্যে যাচাই করেন।"],
        ["I agree to the Terms & Conditions and understand all rules", "Я согласен с условиями и понимаю все правила", "أوافق على الشروط والأحكام وأفهم جميع القواعد", "Acepto los Términos y Condiciones y entiendo todas las reglas", "मैं नियम और शर्तों से सहमत हूँ और सभी नियम समझता हूँ", "我同意条款与条件，并了解所有规则", "আমি শর্তাবলিতে সম্মত এবং সব নিয়ম বুঝেছি"],
        ["Confirm & Continue", "Подтвердить и продолжить", "تأكيد ومتابعة", "Confirmar y continuar", "पुष्टि करें और आगे बढ़ें", "确认并继续", "নিশ্চিত করে চালিয়ে যান"],
        ["Hi,", "Привет,", "أهلًا،", "Hola,", "हाय,", "嗨，", "হাই,"],
        ["farmer", "фермер", "مزارع", "granjero", "किसान", "农夫", "কৃষক"],
        ["Withdraw", "Вывод", "سحب", "Retirar", "निकासी", "提现", "উত্তোলন"],
        ["Invite friends", "Пригласить друзей", "ادعُ أصدقاءك", "Invitar amigos", "दोस्तों को आमंत्रित करें", "邀请好友", "বন্ধুদের আমন্ত্রণ জানান"],
        ["To claim: keep your referral link in your Telegram bio.", "Чтобы получить: добавьте свою реферальную ссылку в био Telegram.", "للاستلام: ضع رابط الإحالة الخاص بك في السيرة الذاتية بتيليجرام.", "Para reclamar: pon tu enlace de referido en tu bio de Telegram.", "क्लेम करने के लिए: अपने Telegram बायो में अपना रेफरल लिंक रखें।", "领取条件：请在 Telegram 个人简介中放上你的邀请链接。", "ক্লেম করতে: আপনার Telegram বায়োতে নিজের রেফার লিংক রাখুন।"],
        ["Get my link", "Получить ссылку", "احصل على رابطي", "Obtener mi enlace", "मेरा लिंक पाएँ", "获取我的链接", "আমার লিংক নিন"],
        ["Add your link to your bio", "Добавьте ссылку в био", "أضف رابطك إلى السيرة", "Añade tu enlace a tu bio", "अपना लिंक बायो में जोड़ें", "把链接添加到简介", "বায়োতে আপনার লিংক যোগ করুন"],
        ["Copy link", "Копировать ссылку", "نسخ الرابط", "Copiar enlace", "लिंक कॉपी करें", "复制链接", "লিংক কপি করুন"],
        ["Link copied", "Ссылка скопирована", "تم نسخ الرابط", "Enlace copiado", "लिंक कॉपी हो गया", "链接已复制", "লিংক কপি হয়েছে"],
        ["Login bonus", "Бонус за вход", "مكافأة تسجيل الدخول", "Bono de inicio de sesión", "लॉगिन बोनस", "登录奖励", "লগইন বোনাস"],
        ["Day {0} of {1}", "День {0} из {1}", "اليوم {0} من {1}", "Día {0} de {1}", "दिन {0} / {1}", "第 {0} 天，共 {1} 天", "দিন {0} / {1}"],
        ["Day {0} claimed", "День {0} получен", "تم استلام اليوم {0}", "Día {0} reclamado", "दिन {0} क्लेम हो गया", "第 {0} 天已领取", "দিন {0} ক্লেম হয়েছে"],
        ["Claim", "Получить", "استلام", "Reclamar", "क्लेम करें", "领取", "ক্লেম করুন"],
        ["Claim +{0} MM$", "Получить +{0} MM$", "استلم +{0} MM$", "Reclamar +{0} MM$", "+{0} MM$ क्लेम करें", "领取 +{0} MM$", "+{0} MM$ ক্লেম করুন"],
        ["Claimed · come back tomorrow", "Получено · приходите завтра", "تم الاستلام · عُد غدًا", "Reclamado · vuelve mañana", "क्लेम हो गया · कल फिर आएँ", "已领取 · 明天再来", "ক্লেম হয়েছে · কাল আবার আসুন"],
        ["Log in every day. Miss a day and it starts again from Day 1.", "Заходите каждый день. Пропустите день — и отсчёт начнётся с 1-го дня.", "سجّل الدخول كل يوم. إذا فاتك يوم فسيبدأ العدّ من اليوم الأول.", "Entra todos los días. Si te saltas un día, empieza de nuevo desde el Día 1.", "रोज़ लॉगिन करें। एक दिन छूटा तो फिर से दिन 1 से शुरू होगा।", "每天登录。漏掉一天将从第 1 天重新开始。", "প্রতিদিন লগইন করুন। একদিন মিস করলে আবার দিন 1 থেকে শুরু হবে।"],
        ["Your farms", "Ваши фермы", "مزارعك", "Tus granjas", "आपके खेत", "你的农场", "আপনার খামারগুলো"],
        ["Farm 1 is free and pays 30 MM$ every hour. Bigger farms pay up to 500 MM$.", "Ферма 1 бесплатна и приносит 30 MM$ каждый час. Большие фермы приносят до 500 MM$.", "المزرعة 1 مجانية وتدفع 30 MM$ كل ساعة. المزارع الأكبر تدفع حتى 500 MM$.", "La Granja 1 es gratis y paga 30 MM$ cada hora. Las granjas más grandes pagan hasta 500 MM$.", "खेत 1 मुफ़्त है और हर घंटे 30 MM$ देता है। बड़े खेत 500 MM$ तक देते हैं।", "农场 1 免费，每小时产出 30 MM$。更大的农场最高可产出 500 MM$。", "খামার 1 বিনামূল্যে এবং প্রতি ঘণ্টায় 30 MM$ দেয়। বড় খামার 500 MM$ পর্যন্ত দেয়।"],
        ["Tasks", "Задания", "المهام", "Tareas", "टास्क", "任务", "টাস্ক"],
        ["Finish simple tasks, get MM$", "Выполняйте простые задания — получайте MM$", "أنجز مهام بسيطة واحصل على MM$", "Completa tareas sencillas y gana MM$", "आसान टास्क पूरे करें, MM$ पाएँ", "完成简单任务，赚取 MM$", "সহজ টাস্ক সম্পন্ন করুন, MM$ পান"],
        ["Up to 1,200 MM$ per friend + 15% of withdrawals", "До 1 200 MM$ за друга + 15% от выводов", "حتى 1,200 MM$ لكل صديق + 15% من السحوبات", "Hasta 1.200 MM$ por amigo + 15% de los retiros", "प्रति दोस्त 1,200 MM$ तक + निकासी का 15%", "每位好友最高 1,200 MM$ + 提现的 15%", "প্রতি বন্ধুতে 1,200 MM$ পর্যন্ত + উত্তোলনের 15%"],
        ["Promo code", "Промокод", "رمز ترويجي", "Código promocional", "प्रोमो कोड", "优惠码", "প্রোমো কোড"],
        ["Have a 6-digit code? Enter it to get MM$.", "Есть 6-значный код? Введите его, чтобы получить MM$.", "لديك رمز من 6 أرقام؟ أدخله لتحصل على MM$.", "¿Tienes un código de 6 dígitos? Introdúcelo para obtener MM$.", "6 अंकों का कोड है? MM$ पाने के लिए दर्ज करें।", "有 6 位数字的代码？输入即可获得 MM$。", "6 সংখ্যার কোড আছে? MM$ পেতে এটি দিন।"],
        ["Enter code", "Введите код", "أدخل الرمز", "Introduce el código", "कोड दर्ज करें", "输入代码", "কোড দিন"],
        ["Apply", "Применить", "تطبيق", "Aplicar", "लागू करें", "应用", "প্রয়োগ করুন"],
        ["Payment proofs", "Подтверждения выплат", "إثباتات الدفع", "Pruebas de pago", "भुगतान के सबूत", "付款凭证", "পেমেন্ট প্রমাণ"],
        ["See real withdrawals paid to our users", "Смотрите реальные выплаты нашим пользователям", "شاهد السحوبات الحقيقية المدفوعة لمستخدمينا", "Mira los retiros reales pagados a nuestros usuarios", "हमारे उपयोगकर्ताओं को किए गए असली भुगतान देखें", "查看已支付给用户的真实提现", "আমাদের ব্যবহারকারীদের দেওয়া আসল উত্তোলন দেখুন"],
        ["Finish simple tasks and get MM$ right away.", "Выполняйте простые задания и сразу получайте MM$.", "أنجز مهام بسيطة واحصل على MM$ فورًا.", "Completa tareas sencillas y gana MM$ al instante.", "आसान टास्क पूरे करें और तुरंत MM$ पाएँ।", "完成简单任务，立即获得 MM$。", "সহজ টাস্ক সম্পন্ন করুন এবং সঙ্গে সঙ্গে MM$ পান।"],
        ["Create your own task", "Создать своё задание", "أنشئ مهمتك الخاصة", "Crea tu propia tarea", "अपना खुद का टास्क बनाएँ", "创建你自己的任务", "নিজের টাস্ক তৈরি করুন"],
        ["Get real members for your channel, group or app", "Получайте реальных участников для канала, группы или приложения", "احصل على أعضاء حقيقيين لقناتك أو مجموعتك أو تطبيقك", "Consigue miembros reales para tu canal, grupo o app", "अपने चैनल, ग्रुप या ऐप के लिए असली मेंबर पाएँ", "为你的频道、群组或应用获取真实成员", "আপনার চ্যানেল, গ্রুপ বা অ্যাপের জন্য আসল সদস্য পান"],
        ["✨ All", "✨ Все", "✨ الكل", "✨ Todo", "✨ सभी", "✨ 全部", "✨ সব"],
        ["⭐ Exclusive", "⭐ Эксклюзив", "⭐ حصرية", "⭐ Exclusivas", "⭐ एक्सक्लूसिव", "⭐ 专属", "⭐ এক্সক্লুসিভ"],
        ["📅 Daily", "📅 Ежедневные", "📅 يومية", "📅 Diarias", "📅 दैनिक", "📅 每日", "📅 দৈনিক"],
        ["🤝 Partner", "🤝 Партнёрские", "🤝 الشركاء", "🤝 Socios", "🤝 पार्टनर", "🤝 合作", "🤝 পার্টনার"],
        ["All", "Все", "الكل", "Todo", "सभी", "全部", "সব"],
        ["Exclusive", "Эксклюзив", "حصرية", "Exclusivas", "एक्सक्लूसिव", "专属", "এক্সক্লুসিভ"],
        ["Daily", "Ежедневные", "يومية", "Diarias", "दैनिक", "每日", "দৈনিক"],
        ["Partner", "Партнёрские", "الشركاء", "Socios", "पार्टनर", "合作", "পার্টনার"],
        ["⏰ Daily tasks come back every day. Resets in", "⏰ Ежедневные задания возвращаются каждый день. Обновление через", "⏰ تعود المهام اليومية كل يوم. تُعاد خلال", "⏰ Las tareas diarias vuelven cada día. Se reinician en", "⏰ दैनिक टास्क हर दिन वापस आते हैं। रीसेट होगा", "⏰ 每日任务每天刷新。重置倒计时：", "⏰ দৈনিক টাস্ক প্রতিদিন ফিরে আসে। রিসেট হবে"],
        ["No tasks right now.", "Сейчас заданий нет.", "لا توجد مهام الآن.", "No hay tareas por ahora.", "अभी कोई टास्क नहीं है।", "暂无任务。", "এখন কোনো টাস্ক নেই।"],
        ["No exclusive tasks right now.", "Сейчас нет эксклюзивных заданий.", "لا توجد مهام حصرية الآن.", "No hay tareas exclusivas por ahora.", "अभी कोई एक्सक्लूसिव टास्क नहीं है।", "暂无专属任务。", "এখন কোনো এক্সক্লুসিভ টাস্ক নেই।"],
        ["No daily tasks right now.", "Сейчас нет ежедневных заданий.", "لا توجد مهام يومية الآن.", "No hay tareas diarias por ahora.", "अभी कोई दैनिक टास्क नहीं है।", "暂无每日任务。", "এখন কোনো দৈনিক টাস্ক নেই।"],
        ["No partner tasks right now.", "Сейчас нет партнёрских заданий.", "لا توجد مهام من الشركاء الآن.", "No hay tareas de socios por ahora.", "अभी कोई पार्टनर टास्क नहीं है।", "暂无合作任务。", "এখন কোনো পার্টনার টাস্ক নেই।"],
        ["Check back soon.", "Загляните позже.", "عُد قريبًا.", "Vuelve pronto.", "जल्द ही फिर देखें।", "请稍后再来。", "শীঘ্রই আবার দেখুন।"],
        ["Check back soon for new tasks.", "Скоро появятся новые задания.", "عُد قريبًا لمهام جديدة.", "Vuelve pronto para ver nuevas tareas.", "नए टास्क के लिए जल्द ही फिर देखें।", "请稍后查看新任务。", "নতুন টাস্কের জন্য শীঘ্রই আবার দেখুন।"],
        ["All done for now.", "На сегодня всё.", "تم كل شيء حاليًا.", "Todo listo por ahora.", "अभी के लिए सब पूरा।", "暂时全部完成。", "আপাতত সব শেষ।"],
        ["Could not load tasks.", "Не удалось загрузить задания.", "تعذّر تحميل المهام.", "No se pudieron cargar las tareas.", "टास्क लोड नहीं हो सके।", "无法加载任务。", "টাস্ক লোড করা যায়নি।"],
        ["Tap to retry", "Нажмите, чтобы повторить", "اضغط للمحاولة مجددًا", "Toca para reintentar", "दोबारा कोशिश करने के लिए टैप करें", "点击重试", "আবার চেষ্টা করতে ট্যাপ করুন"],
        ["Daily ads are not available right now.", "Ежедневная реклама сейчас недоступна.", "الإعلانات اليومية غير متاحة حاليًا.", "Los anuncios diarios no están disponibles ahora.", "दैनिक विज्ञापन अभी उपलब्ध नहीं हैं।", "每日广告暂不可用。", "দৈনিক বিজ্ঞাপন এখন পাওয়া যাচ্ছে না।"],
        ["Could not reach the ads service", "Не удалось связаться с рекламным сервисом", "تعذّر الوصول إلى خدمة الإعلانات", "No se pudo conectar con el servicio de anuncios", "विज्ञापन सेवा से संपर्क नहीं हो सका", "无法连接广告服务", "বিজ্ঞাপন সেবার সাথে সংযোগ করা যায়নি"],
        ["Loading task…", "Загрузка задания…", "جارٍ تحميل المهمة…", "Cargando tarea…", "टास्क लोड हो रहा है…", "正在加载任务…", "টাস্ক লোড হচ্ছে…"],
        ["⏳ Server is waking up… please wait", "⏳ Сервер просыпается… подождите", "⏳ الخادم يعمل الآن… يرجى الانتظار", "⏳ El servidor se está activando… espera", "⏳ सर्वर चालू हो रहा है… कृपया प्रतीक्षा करें", "⏳ 服务器正在唤醒…请稍候", "⏳ সার্ভার চালু হচ্ছে… অনুগ্রহ করে অপেক্ষা করুন"],
        ["Load more", "Показать ещё", "عرض المزيد", "Cargar más", "और लोड करें", "加载更多", "আরও লোড করুন"],
        ["Verified join", "Проверенная подписка", "انضمام موثّق", "Unión verificada", "सत्यापित जॉइन", "已验证加入", "যাচাইকৃত জয়েন"],
        ["Join", "Вступить", "انضم", "Unirse", "जॉइन करें", "加入", "জয়েন করুন"],
        ["Start", "Начать", "ابدأ", "Iniciar", "शुरू करें", "开始", "শুরু করুন"],
        ["Watch", "Смотреть", "شاهد", "Ver", "देखें", "观看", "দেখুন"],
        ["Verify", "Проверить", "تحقّق", "Verificar", "सत्यापित करें", "验证", "যাচাই করুন"],
        ["Claim in {0}s", "Получить через {0} с", "استلم بعد {0} ث", "Reclamar en {0} s", "{0} सेकंड में क्लेम करें", "{0} 秒后领取", "{0} সেকেন্ডে ক্লেম করুন"],
        ["Checking...", "Проверка...", "جارٍ التحقق...", "Comprobando...", "जाँच हो रही है...", "检查中...", "যাচাই হচ্ছে..."],
        ["Loading...", "Загрузка...", "جارٍ التحميل...", "Cargando...", "लोड हो रहा है...", "加载中...", "লোড হচ্ছে..."],
        ["Sending...", "Отправка...", "جارٍ الإرسال...", "Enviando...", "भेजा जा रहा है...", "发送中...", "পাঠানো হচ্ছে..."],
        ["✓ Done today", "✓ Выполнено сегодня", "✓ تم اليوم", "✓ Hecho hoy", "✓ आज पूरा हुआ", "✓ 今日已完成", "✓ আজ সম্পন্ন"],
        ["✓ Done", "✓ Готово", "✓ تم", "✓ Hecho", "✓ पूरा हुआ", "✓ 已完成", "✓ সম্পন্ন"],
        ["{0}/{1} today", "{0}/{1} сегодня", "{0}/{1} اليوم", "{0}/{1} hoy", "आज {0}/{1}", "今日 {0}/{1}", "আজ {0}/{1}"],
        ["Invite & earn", "Приглашай и зарабатывай", "ادعُ واكسب", "Invita y gana", "आमंत्रित करें और कमाएँ", "邀请赚钱", "আমন্ত্রণ জানান ও আয় করুন"],
        ["Share your link and earn at every step your friend completes, plus 15% when they withdraw and 5% from their friends.", "Делитесь ссылкой и получайте награду за каждый шаг друга, а также 15% с его вывода и 5% с выводов его друзей.", "شارك رابطك واكسب عند كل خطوة يُكملها صديقك، إضافةً إلى 15% عند سحبه و5% من أصدقائه.", "Comparte tu enlace y gana en cada paso que complete tu amigo, más un 15% cuando retire y un 5% de sus amigos.", "अपना लिंक शेयर करें और दोस्त के हर कदम पर कमाएँ, साथ ही उसके निकासी करने पर 15% और उसके दोस्तों से 5% पाएँ।", "分享你的链接，好友每完成一步你都能赚取奖励，好友提现时再得 15%，好友的好友提现时得 5%。", "আপনার লিঙ্ক শেয়ার করুন এবং বন্ধু প্রতিটি ধাপ সম্পন্ন করলে আয় করুন, সাথে বন্ধু উত্তোলন করলে 15% এবং তাদের বন্ধুদের থেকে 5% পান।"],
        ["🪙 up to 1,200 MM$ / friend", "🪙 до 1 200 MM$ / друг", "🪙 حتى 1,200 MM$ / صديق", "🪙 hasta 1.200 MM$ / amigo", "🪙 प्रति दोस्त 1,200 MM$ तक", "🪙 每位好友最高 1,200 MM$", "🪙 প্রতি বন্ধুতে 1,200 MM$ পর্যন্ত"],
        ["📈 15% + 5% withdraw", "📈 15% + 5% с выводов", "📈 15% + 5% من السحب", "📈 15% + 5% de retiros", "📈 निकासी पर 15% + 5%", "📈 提现 15% + 5%", "📈 উত্তোলনে 15% + 5%"],
        ["Your invite link", "Ваша пригласительная ссылка", "رابط دعوتك", "Tu enlace de invitación", "आपका आमंत्रण लिंक", "你的邀请链接", "আপনার আমন্ত্রণ লিঙ্ক"],
        ["Loading your link...", "Загрузка ссылки...", "جارٍ تحميل رابطك...", "Cargando tu enlace...", "आपका लिंक लोड हो रहा है...", "正在加载你的链接...", "আপনার লিঙ্ক লোড হচ্ছে..."],
        ["Copy", "Копировать", "نسخ", "Copiar", "कॉपी करें", "复制", "কপি করুন"],
        ["Share", "Поделиться", "مشاركة", "Compartir", "शेयर करें", "分享", "শেয়ার করুন"],
        ["Friends joined", "Друзей присоединилось", "الأصدقاء المنضمّون", "Amigos unidos", "जुड़े दोस्त", "已加入好友", "যোগ দেওয়া বন্ধু"],
        ["MM$ earned", "MM$ заработано", "MM$ المكتسبة", "MM$ ganados", "MM$ कमाए", "已赚 MM$", "MM$ আয় হয়েছে"],
        ["Collected from referrals", "Получено с рефералов", "المُحصَّل من الإحالات", "Obtenido de referidos", "रेफ़रल से मिला", "来自推荐的收益", "রেফারেল থেকে প্রাপ্ত"],
        ["{0}/{1} steps", "{0}/{1} шагов", "{0}/{1} خطوات", "{0}/{1} pasos", "{0}/{1} चरण", "{0}/{1} 步", "{0}/{1} ধাপ"],
        ["Friend joins", "Друг присоединяется", "صديق ينضم", "Un amigo se une", "दोस्त जुड़ता है", "好友加入", "বন্ধু যোগ দেয়"],
        ["+50 MM$ the moment a friend joins", "+50 MM$ сразу, как друг присоединится", "+50 MM$ لحظة انضمام صديق", "+50 MM$ en cuanto un amigo se une", "दोस्त के जुड़ते ही +50 MM$", "好友一加入即得 +50 MM$", "বন্ধু যোগ দেওয়ামাত্র +50 MM$"],
        ["Friend finishes 10 tasks", "Друг выполняет 10 заданий", "صديق يُنهي 10 مهام", "Un amigo termina 10 tareas", "दोस्त 10 टास्क पूरे करता है", "好友完成 10 个任务", "বন্ধু 10টি টাস্ক সম্পন্ন করে"],
        ["+200 MM$ per friend", "+200 MM$ за друга", "+200 MM$ لكل صديق", "+200 MM$ por amigo", "प्रति दोस्त +200 MM$", "每位好友 +200 MM$", "প্রতি বন্ধুতে +200 MM$"],
        ["Friend claims 3 farms in 1 day", "Друг собирает урожай с 3 ферм за 1 день", "صديق يستلم من 3 مزارع في يوم واحد", "Un amigo reclama 3 granjas en 1 día", "दोस्त 1 दिन में 3 खेतों से क्लेम करता है", "好友 1 天内领取 3 个农场", "বন্ধু 1 দিনে 3টি খামার থেকে ক্লেম করে"],
        ["Friend finishes 10 Adsgram tasks", "Друг выполняет 10 заданий Adsgram", "صديق يُنهي 10 مهام Adsgram", "Un amigo termina 10 tareas de Adsgram", "दोस्त 10 Adsgram टास्क पूरे करता है", "好友完成 10 个 Adsgram 任务", "বন্ধু 10টি Adsgram টাস্ক সম্পন্ন করে"],
        ["+250 MM$ per friend", "+250 MM$ за друга", "+250 MM$ لكل صديق", "+250 MM$ por amigo", "प्रति दोस्त +250 MM$", "每位好友 +250 MM$", "প্রতি বন্ধুতে +250 MM$"],
        ["Friend unlocks 5 farms", "Друг открывает 5 ферм", "صديق يفتح 5 مزارع", "Un amigo desbloquea 5 granjas", "दोस्त 5 खेत अनलॉक करता है", "好友解锁 5 个农场", "বন্ধু 5টি খামার আনলক করে"],
        ["+500 MM$ per friend", "+500 MM$ за друга", "+500 MM$ لكل صديق", "+500 MM$ por amigo", "प्रति दोस्त +500 MM$", "每位好友 +500 MM$", "প্রতি বন্ধুতে +500 MM$"],
        ["Friend withdraws", "Друг выводит средства", "صديق يسحب", "Un amigo retira", "दोस्त निकासी करता है", "好友提现", "বন্ধু উত্তোলন করে"],
        ["+15% of every approved withdrawal", "+15% от каждого одобренного вывода", "+15% من كل سحب مُعتمد", "+15% de cada retiro aprobado", "हर स्वीकृत निकासी का +15%", "每笔已批准提现的 +15%", "প্রতিটি অনুমোদিত উত্তোলনের +15%"],
        ["Friend's friend withdraws", "Друг друга выводит средства", "صديق صديقك يسحب", "El amigo de tu amigo retira", "दोस्त का दोस्त निकासी करता है", "好友的好友提现", "বন্ধুর বন্ধু উত্তোলন করে"],
        ["+5% of every approved withdrawal", "+5% от каждого одобренного вывода", "+5% من كل سحب مُعتمد", "+5% de cada retiro aprobado", "हर स्वीकृत निकासी का +5%", "每笔已批准提现的 +5%", "প্রতিটি অনুমোদিত উত্তোলনের +5%"],
        ["Milestone bonuses", "Бонусы за достижения", "مكافآت المراحل", "Bonos por hitos", "माइलस्टोन बोनस", "里程碑奖励", "মাইলস্টোন বোনাস"],
        ["Reached in Friend milestones below", "Достигаются в разделе «Цели по друзьям» ниже", "تُحقَّق في مراحل الأصدقاء أدناه", "Se logran en los hitos de amigos de abajo", "नीचे दोस्त माइलस्टोन में हासिल होता है", "在下方“好友里程碑”中达成", "নিচের বন্ধু মাইলস্টোনে অর্জিত হয়"],
        ["Not yet", "Пока нет", "ليس بعد", "Aún no", "अभी नहीं", "尚未", "এখনও না"],
        ["{0} times", "{0} раз", "{0} مرات", "{0} veces", "{0} बार", "{0} 次", "{0} বার"],
        ["{0} time", "{0} раз", "{0} مرة", "{0} vez", "{0} बार", "{0} 次", "{0} বার"],
        ["{0} reached", "{0} достигнуто", "{0} تم بلوغها", "{0} alcanzados", "{0} हासिल", "已达成 {0} 次", "{0} অর্জিত"],
        ["Friend milestones", "Цели по друзьям", "مراحل الأصدقاء", "Hitos de amigos", "दोस्त माइलस्टोन", "好友里程碑", "বন্ধু মাইলস্টোন"],
        ["Next goal:", "Следующая цель:", "الهدف التالي:", "Próximo objetivo:", "अगला लक्ष्य:", "下一个目标：", "পরবর্তী লক্ষ্য:"],
        ["{0} active friends", "{0} активных друзей", "{0} أصدقاء نشطين", "{0} amigos activos", "{0} सक्रिय दोस्त", "{0} 位活跃好友", "{0} জন সক্রিয় বন্ধু"],
        ["All 10 milestones done 🎉", "Все 10 целей выполнены 🎉", "اكتملت جميع المراحل العشر 🎉", "¡Los 10 hitos completados! 🎉", "सभी 10 माइलस्टोन पूरे 🎉", "10 个里程碑全部完成 🎉", "সব 10টি মাইলস্টোন সম্পন্ন 🎉"],
        ["Reward", "Награда", "المكافأة", "Recompensa", "इनाम", "奖励", "পুরস্কার"],
        ["· {0} to go", "· осталось {0}", "· المتبقي {0}", "· faltan {0}", "· {0} बाकी", "· 还差 {0}", "· আর {0} বাকি"],
        ["You are a legend!", "Вы легенда!", "أنت أسطورة!", "¡Eres una leyenda!", "आप लीजेंड हैं!", "你是传奇！", "আপনি একজন কিংবদন্তি!"],
        ["active", "активных", "نشط", "activos", "सक्रिय", "活跃", "সক্রিয়"],
        ["✓ Got", "✓ Получено", "✓ تم", "✓ Obtenido", "✓ मिल गया", "✓ 已获得", "✓ পেয়েছেন"],
        ["A friend becomes active after their first farm claim.", "Друг становится активным после первого сбора урожая на ферме.", "يصبح الصديق نشطًا بعد أول استلام له من المزرعة.", "Un amigo se vuelve activo tras su primer reclamo en la granja.", "दोस्त अपने पहले खेत क्लेम के बाद सक्रिय माना जाता है।", "好友首次领取农场收益后即视为活跃。", "বন্ধু তার প্রথম খামার ক্লেমের পর সক্রিয় হয়।"],
        ["Ready to claim", "Готово к сбору", "جاهز للاستلام", "Listo para reclamar", "क्लेम के लिए तैयार", "可领取", "ক্লেমের জন্য প্রস্তুত"],
        ["Earning per day", "Доход в день", "الأرباح يوميًا", "Ganancia por día", "प्रति दिन कमाई", "每日收益", "দৈনিক আয়"],
        ["Farm {0}", "Ферма {0}", "المزرعة {0}", "Granja {0}", "खेत {0}", "农场 {0}", "খামার {0}"],
        ["+{0} MM$ every {1}h", "+{0} MM$ каждые {1} ч", "+{0} MM$ كل {1} ساعة", "+{0} MM$ cada {1} h", "हर {1} घंटे +{0} MM$", "每 {1} 小时 +{0} MM$", "প্রতি {1} ঘণ্টায় +{0} MM$"],
        ["Buy · {0} MM$", "Купить · {0} MM$", "شراء · {0} MM$", "Comprar · {0} MM$", "खरीदें · {0} MM$", "购买 · {0} MM$", "কিনুন · {0} MM$"],
        ["▶ Claim +{0} MM$", "▶ Получить +{0} MM$", "▶ استلم +{0} MM$", "▶ Reclamar +{0} MM$", "▶ +{0} MM$ क्लेम करें", "▶ 领取 +{0} MM$", "▶ +{0} MM$ ক্লেম করুন"],
        ["Loading farms...", "Загрузка ферм...", "جارٍ تحميل المزارع...", "Cargando granjas...", "खेत लोड हो रहे हैं...", "正在加载农场...", "খামার লোড হচ্ছে..."],
        ["Couldn't load farms · tap to retry", "Не удалось загрузить фермы · нажмите, чтобы повторить", "تعذّر تحميل المزارع · اضغط للمحاولة مجددًا", "No se pudieron cargar las granjas · toca para reintentar", "खेत लोड नहीं हो सके · दोबारा कोशिश के लिए टैप करें", "无法加载农场 · 点击重试", "খামার লোড করা যায়নি · আবার চেষ্টা করতে ট্যাপ করুন"],
        ["Watch one ad to claim a farm. Buy bigger farms with MM$ to earn more.", "Посмотрите одну рекламу, чтобы забрать награду с фермы. Покупайте фермы покрупнее за MM$, чтобы зарабатывать больше.", "شاهد إعلانًا واحدًا لاستلام مزرعة. اشترِ مزارع أكبر بـ MM$ لتكسب أكثر.", "Mira un anuncio para reclamar una granja. Compra granjas más grandes con MM$ para ganar más.", "खेत क्लेम करने के लिए एक विज्ञापन देखें। ज़्यादा कमाने के लिए MM$ से बड़े खेत खरीदें।", "观看一条广告即可领取农场收益。用 MM$ 购买更大的农场，赚得更多。", "খামার ক্লেম করতে একটি বিজ্ঞাপন দেখুন। বেশি আয় করতে MM$ দিয়ে বড় খামার কিনুন।"],
        ["+{0} MM$ claimed!", "+{0} MM$ получено!", "تم استلام +{0} MM$!", "¡+{0} MM$ reclamados!", "+{0} MM$ क्लेम हुए!", "已领取 +{0} MM$！", "+{0} MM$ ক্লেম হয়েছে!"],
        ["{0} is yours!", "{0} теперь ваша!", "أصبحت {0} لك!", "¡{0} es tuya!", "{0} अब आपका है!", "你获得了 {0}！", "{0} এখন আপনার!"],
        ["Buy {0} for {1} MM$?", "Купить {0} за {1} MM$?", "هل تشتري {0} مقابل {1} MM$؟", "¿Comprar {0} por {1} MM$?", "{0} को {1} MM$ में खरीदें?", "用 {1} MM$ 购买 {0}？", "{1} MM$ দিয়ে {0} কিনবেন?"],
        ["+{0} MM$ login bonus!", "+{0} MM$ бонус за вход!", "+{0} MM$ مكافأة تسجيل الدخول!", "¡Bono de inicio de sesión de +{0} MM$!", "+{0} MM$ लॉगिन बोनस!", "登录奖励 +{0} MM$！", "+{0} MM$ লগইন বোনাস!"],
        ["+{0} MM$ from promo!", "+{0} MM$ по промокоду!", "+{0} MM$ من الرمز الترويجي!", "¡+{0} MM$ del código promocional!", "प्रोमो से +{0} MM$!", "优惠码奖励 +{0} MM$！", "প্রোমো থেকে +{0} MM$!"],
        ["No username", "Нет имени пользователя", "لا يوجد اسم مستخدم", "Sin nombre de usuario", "कोई यूज़रनेम नहीं", "无用户名", "ইউজারনেম নেই"],
        ["🔥 {0} day streak", "🔥 серия {0} дн.", "🔥 سلسلة {0} يوم", "🔥 racha de {0} días", "🔥 {0} दिन की लगातार सीरीज़", "🔥 连续 {0} 天", "🔥 টানা {0} দিন"],
        ["🔥 Login streak", "🔥 Серия входов", "🔥 سلسلة الدخول", "🔥 Racha de inicio de sesión", "🔥 लॉगिन स्ट्रीक", "🔥 连续登录", "🔥 লগইন স্ট্রিক"],
        ["Claimed today", "Получено сегодня", "تم الاستلام اليوم", "Reclamado hoy", "आज क्लेम हो गया", "今日已领取", "আজ ক্লেম হয়েছে"],
        ["Claim today to keep it", "Получите сегодня, чтобы сохранить", "استلم اليوم للحفاظ عليها", "Reclama hoy para mantenerla", "बनाए रखने के लिए आज क्लेम करें", "今天领取以保持连续", "ধরে রাখতে আজ ক্লেম করুন"],
        ["Balance", "Баланс", "الرصيد", "Saldo", "बैलेंस", "余额", "ব্যালেন্স"],
        ["Referral earned", "Заработано с рефералов", "أرباح الإحالات", "Ganado por referidos", "रेफ़रल से कमाई", "推荐收益", "রেফারেল থেকে আয়"],
        ["Farm claims", "Сборы с ферм", "استلامات المزرعة", "Reclamos de granja", "खेत क्लेम", "农场领取", "খামার ক্লেম"],
        ["Tasks done", "Заданий выполнено", "المهام المنجزة", "Tareas hechas", "पूरे किए टास्क", "已完成任务", "সম্পন্ন টাস্ক"],
        ["Friends", "Друзья", "الأصدقاء", "Amigos", "दोस्त", "好友", "বন্ধু"],
        ["Withdrawals", "Выводы", "السحوبات", "Retiros", "निकासी", "提现", "উত্তোলন"],
        ["paid", "выплачено", "مدفوعة", "pagados", "भुगतान हुए", "已支付", "পরিশোধিত"],
        ["Account", "Аккаунт", "الحساب", "Cuenta", "अकाउंट", "账户", "অ্যাকাউন্ট"],
        ["Rewards", "Награды", "المكافآت", "Recompensas", "इनाम", "奖励", "পুরস্কার"],
        ["Withdraw history", "История выводов", "سجل السحب", "Historial de retiros", "निकासी इतिहास", "提现记录", "উত্তোলনের ইতিহাস"],
        ["Min 2,500 MM$ · 3 farm claims first", "Мин. 2 500 MM$ · сначала 3 сбора с ферм", "الحد الأدنى 2,500 MM$ · 3 استلامات من المزرعة أولًا", "Mín. 2.500 MM$ · primero 3 reclamos de granja", "न्यूनतम 2,500 MM$ · पहले 3 खेत क्लेम", "最低 2,500 MM$ · 需先领取 3 次农场收益", "সর্বনিম্ন 2,500 MM$ · আগে 3টি খামার ক্লেম"],
        ["Pending and paid requests", "Ожидающие и выплаченные заявки", "الطلبات المعلّقة والمدفوعة", "Solicitudes pendientes y pagadas", "लंबित और भुगतान किए गए अनुरोध", "待处理和已支付的申请", "মুলতুবি ও পরিশোধিত অনুরোধ"],
        ["Enter a code for free MM$", "Введите код и получите MM$ бесплатно", "أدخل رمزًا لتحصل على MM$ مجانًا", "Introduce un código y gana MM$ gratis", "मुफ़्त MM$ के लिए कोड दर्ज करें", "输入代码免费获得 MM$", "বিনামূল্যে MM$ পেতে কোড দিন"],
        ["Earn up to 1,200 MM$ per friend", "Зарабатывайте до 1 200 MM$ за друга", "اكسب حتى 1,200 MM$ لكل صديق", "Gana hasta 1.200 MM$ por amigo", "प्रति दोस्त 1,200 MM$ तक कमाएँ", "每位好友最高赚 1,200 MM$", "প্রতি বন্ধুতে 1,200 MM$ পর্যন্ত আয় করুন"],
        ["Copy my invite link", "Скопировать мою ссылку", "انسخ رابط دعوتي", "Copiar mi enlace de invitación", "मेरा आमंत्रण लिंक कॉपी करें", "复制我的邀请链接", "আমার আমন্ত্রণ লিঙ্ক কপি করুন"],
        ["Share it and earn", "Делитесь и зарабатывайте", "شاركه واكسب", "Compártelo y gana", "शेयर करें और कमाएँ", "分享并赚钱", "শেয়ার করুন ও আয় করুন"],
        ["ID copied!", "ID скопирован!", "تم نسخ المعرّف!", "¡ID copiado!", "ID कॉपी हो गया!", "ID 已复制！", "ID কপি হয়েছে!"],
        ["Invite link copied!", "Ссылка скопирована!", "تم نسخ رابط الدعوة!", "¡Enlace de invitación copiado!", "आमंत्रण लिंक कॉपी हो गया!", "邀请链接已复制！", "আমন্ত্রণ লিঙ্ক কপি হয়েছে!"],
        ["Link copied!", "Ссылка скопирована!", "تم نسخ الرابط!", "¡Enlace copiado!", "लिंक कॉपी हो गया!", "链接已复制！", "লিঙ্ক কপি হয়েছে!"],
        ["Copied", "Скопировано", "تم النسخ", "Copiado", "कॉपी हो गया", "已复制", "কপি হয়েছে"],
        ["Copy failed", "Не удалось скопировать", "فشل النسخ", "Error al copiar", "कॉपी नहीं हो सका", "复制失败", "কপি ব্যর্থ হয়েছে"],
        ["Home", "Главная", "الرئيسية", "Inicio", "होम", "首页", "হোম"],
        ["Farm", "Ферма", "المزرعة", "Granja", "खेत", "农场", "খামার"],
        ["Invite", "Друзья", "دعوة", "Invitar", "आमंत्रण", "邀请", "আমন্ত্রণ"],
        ["Profile", "Профиль", "الملف الشخصي", "Perfil", "प्रोफ़ाइल", "个人资料", "প্রোফাইল"],
        ["Language", "Язык", "اللغة", "Idioma", "भाषा", "语言", "ভাষা"],
        ["Choose your language", "Выберите язык", "اختر لغتك", "Elige tu idioma", "अपनी भाषा चुनें", "选择你的语言", "আপনার ভাষা বেছে নিন"],
        ["Minimum {0} MM$", "Минимум {0} MM$", "الحد الأدنى {0} MM$", "Mínimo {0} MM$", "न्यूनतम {0} MM$", "最低 {0} MM$", "সর্বনিম্ন {0} MM$"],
        ["Before you withdraw", "Перед выводом", "قبل السحب", "Antes de retirar", "निकासी से पहले", "提现之前", "উত্তোলনের আগে"],
        ["Claim {0} farms", "Соберите урожай с {0} ферм", "استلم من {0} مزارع", "Reclama {0} granjas", "{0} खेत क्लेम करें", "领取 {0} 次农场收益", "{0}টি খামার ক্লেম করুন"],
        ["{0} of {1} claimed. No time limit, your progress stays saved.", "{0} из {1} получено. Без ограничения по времени, прогресс сохраняется.", "تم استلام {0} من {1}. لا يوجد حد زمني، ويبقى تقدمك محفوظًا.", "{0} de {1} reclamadas. Sin límite de tiempo, tu progreso se guarda.", "{1} में से {0} क्लेम हुए। कोई समय सीमा नहीं, आपकी प्रगति सुरक्षित रहती है।", "已领取 {0}/{1}。没有时间限制，进度会被保存。", "{1}-এর মধ্যে {0} ক্লেম হয়েছে। কোনো সময়সীমা নেই, আপনার অগ্রগতি সংরক্ষিত থাকে।"],
        ["Have {0} MM$ or more", "Иметь {0} MM$ или больше", "امتلك {0} MM$ أو أكثر", "Tener {0} MM$ o más", "{0} MM$ या उससे ज़्यादा हों", "拥有 {0} MM$ 或更多", "{0} MM$ বা তার বেশি থাকতে হবে"],
        ["You have enough", "Достаточно", "لديك ما يكفي", "Tienes suficiente", "आपके पास पर्याप्त है", "余额足够", "আপনার কাছে যথেষ্ট আছে"],
        ["You need {0} more MM$", "Нужно ещё {0} MM$", "تحتاج {0} MM$ إضافية", "Necesitas {0} MM$ más", "आपको {0} MM$ और चाहिए", "还需要 {0} MM$", "আরও {0} MM$ দরকার"],
        ["Finish {0} tasks", "Выполните {0} заданий", "أنجز {0} مهام", "Completa {0} tareas", "{0} टास्क पूरे करें", "完成 {0} 个任务", "{0}টি টাস্ক সম্পন্ন করুন"],
        ["{0} of {1} done", "{0} из {1} выполнено", "تم {0} من {1}", "{0} de {1} hechas", "{1} में से {0} पूरे", "已完成 {0}/{1}", "{1}-এর মধ্যে {0} সম্পন্ন"],
        ["Your account is new", "Ваш аккаунт новый", "حسابك جديد", "Tu cuenta es nueva", "आपका अकाउंट नया है", "你的账号是新账号", "আপনার অ্যাকাউন্ট নতুন"],
        ["Wait {0} more hour(s)", "Подождите ещё {0} ч", "انتظر {0} ساعة إضافية", "Espera {0} hora(s) más", "{0} घंटे और प्रतीक्षा करें", "还需等待 {0} 小时", "আরও {0} ঘণ্টা অপেক্ষা করুন"],
        ["Your TonKeeper wallet", "Ваш кошелёк TonKeeper", "محفظة TonKeeper الخاصة بك", "Tu billetera TonKeeper", "आपका TonKeeper वॉलेट", "你的 TonKeeper 钱包", "আপনার TonKeeper ওয়ালেট"],
        ["Paste", "Вставить", "لصق", "Pegar", "पेस्ट करें", "粘贴", "পেস্ট করুন"],
        ["How much?", "Сколько?", "كم المبلغ؟", "¿Cuánto?", "कितना?", "多少？", "কত?"],
        ["Min", "Мин", "الأدنى", "Mín", "न्यूनतम", "最小", "সর্বনিম্ন"],
        ["Max", "Макс", "الأقصى", "Máx", "अधिकतम", "最大", "সর্বোচ্চ"],
        ["Enter an amount to see what you get", "Введите сумму, чтобы увидеть, сколько получите", "أدخل مبلغًا لترى ما ستحصل عليه", "Introduce una cantidad para ver cuánto recibes", "आप कितना पाएँगे यह देखने के लिए राशि दर्ज करें", "输入金额查看到账数额", "কত পাবেন দেখতে একটি পরিমাণ দিন"],
        ["You send", "Вы отправляете", "ترسل", "Envías", "आप भेजते हैं", "你支付", "আপনি পাঠান"],
        ["Worth", "Стоимость", "القيمة", "Valor", "मूल्य", "价值", "মূল্য"],
        ["Fee (5%)", "Комиссия (5%)", "الرسوم (5%)", "Comisión (5%)", "शुल्क (5%)", "手续费 (5%)", "ফি (5%)"],
        ["You receive", "Вы получаете", "تستلم", "Recibes", "आपको मिलेगा", "你将收到", "আপনি পাবেন"],
        ["A 5% fee is taken from the payout. Requests are checked by an admin and paid in 3 to 48 hours.", "С выплаты удерживается комиссия 5%. Заявки проверяет администратор, выплата занимает от 3 до 48 часов.", "تُخصم رسوم 5% من المبلغ المدفوع. يراجع المشرف الطلبات ويتم الدفع خلال 3 إلى 48 ساعة.", "Se descuenta una comisión del 5% del pago. Un administrador revisa las solicitudes y se pagan en 3 a 48 horas.", "भुगतान से 5% शुल्क काटा जाता है। एडमिन अनुरोध जाँचता है और 3 से 48 घंटों में भुगतान होता है।", "将从付款中扣除 5% 手续费。申请由管理员审核，3 至 48 小时内支付。", "পেআউট থেকে 5% ফি কাটা হয়। অ্যাডমিন অনুরোধ যাচাই করেন এবং 3 থেকে 48 ঘণ্টার মধ্যে পরিশোধ হয়।"],
        ["Submit withdrawal", "Отправить заявку на вывод", "إرسال طلب السحب", "Enviar retiro", "निकासी जमा करें", "提交提现", "উত্তোলন জমা দিন"],
        ["Withdrawal in progress", "Вывод в обработке", "السحب قيد المعالجة", "Retiro en curso", "निकासी प्रक्रिया में है", "提现处理中", "উত্তোলন প্রক্রিয়াধীন"],
        ["Withdrawals are closed", "Выводы закрыты", "السحب مغلق", "Los retiros están cerrados", "निकासी बंद है", "提现已关闭", "উত্তোলন বন্ধ"],
        ["Claim {0} more farms first", "Сначала соберите урожай ещё с {0} ферм", "استلم من {0} مزارع أخرى أولًا", "Primero reclama {0} granjas más", "पहले {0} और खेत क्लेम करें", "请先再领取 {0} 次农场收益", "আগে আরও {0}টি খামার ক্লেম করুন"],
        ["Claim {0} more farm first", "Сначала соберите урожай ещё с {0} фермы", "استلم من {0} مزرعة أخرى أولًا", "Primero reclama {0} granja más", "पहले {0} और खेत क्लेम करें", "请先再领取 {0} 次农场收益", "আগে আরও {0}টি খামার ক্লেম করুন"],
        ["Not enough MM$ yet", "Пока недостаточно MM$", "لا يوجد MM$ كافٍ بعد", "Aún no tienes suficientes MM$", "अभी पर्याप्त MM$ नहीं हैं", "MM$ 还不够", "এখনও যথেষ্ট MM$ নেই"],
        ["Save new wallet", "Сохранить новый кошелёк", "حفظ المحفظة الجديدة", "Guardar nueva billetera", "नया वॉलेट सेव करें", "保存新钱包", "নতুন ওয়ালেট সংরক্ষণ করুন"],
        ["You already have a withdrawal being processed. Wait until it is approved or rejected.", "У вас уже есть вывод в обработке. Дождитесь его одобрения или отклонения.", "لديك طلب سحب قيد المعالجة بالفعل. انتظر حتى تتم الموافقة عليه أو رفضه.", "Ya tienes un retiro en proceso. Espera a que sea aprobado o rechazado.", "आपकी एक निकासी पहले से प्रक्रिया में है। उसके स्वीकृत या अस्वीकृत होने तक प्रतीक्षा करें।", "你已有一笔提现正在处理。请等待其被批准或拒绝。", "আপনার একটি উত্তোলন ইতিমধ্যে প্রক্রিয়াধীন। এটি অনুমোদিত বা প্রত্যাখ্যাত হওয়া পর্যন্ত অপেক্ষা করুন।"],
        ["Withdrawals are closed right now.", "Выводы сейчас закрыты.", "السحب مغلق حاليًا.", "Los retiros están cerrados ahora mismo.", "निकासी अभी बंद है।", "目前提现已关闭。", "এখন উত্তোলন বন্ধ আছে।"],
        ["🔒 This wallet is locked to your account.", "🔒 Этот кошелёк привязан к вашему аккаунту.", "🔒 هذه المحفظة مرتبطة بحسابك.", "🔒 Esta billetera está vinculada a tu cuenta.", "🔒 यह वॉलेट आपके अकाउंट से लॉक है।", "🔒 此钱包已绑定到你的账号。", "🔒 এই ওয়ালেট আপনার অ্যাকাউন্টে লক করা আছে।"],
        ["⏳ Wallet change is waiting for the admin.", "⏳ Смена кошелька ожидает администратора.", "⏳ تغيير المحفظة بانتظار المشرف.", "⏳ El cambio de billetera espera al administrador.", "⏳ वॉलेट बदलाव एडमिन की प्रतीक्षा में है।", "⏳ 更换钱包正在等待管理员处理。", "⏳ ওয়ালেট পরিবর্তন অ্যাডমিনের অপেক্ষায় আছে।"],
        ["Request a wallet change ({0} left)", "Запросить смену кошелька (осталось: {0})", "اطلب تغيير المحفظة (المتبقي: {0})", "Solicitar cambio de billetera (quedan {0})", "वॉलेट बदलने का अनुरोध करें ({0} बाकी)", "申请更换钱包（剩余 {0} 次）", "ওয়ালেট পরিবর্তনের অনুরোধ করুন ({0} বাকি)"],
        ["No wallet changes left.", "Смен кошелька больше нет.", "لا توجد تغييرات متبقية للمحفظة.", "No quedan cambios de billetera.", "वॉलेट बदलने के मौके नहीं बचे।", "没有剩余的更换钱包次数。", "ওয়ালেট পরিবর্তনের আর সুযোগ নেই।"],
        ["✅ Wallet change approved. Enter the new address and save.", "✅ Смена кошелька одобрена. Введите новый адрес и сохраните.", "✅ تمت الموافقة على تغيير المحفظة. أدخل العنوان الجديد واحفظه.", "✅ Cambio de billetera aprobado. Introduce la nueva dirección y guarda.", "✅ वॉलेट बदलाव स्वीकृत। नया पता दर्ज करें और सेव करें।", "✅ 更换钱包已批准。请输入新地址并保存。", "✅ ওয়ালেট পরিবর্তন অনুমোদিত। নতুন ঠিকানা দিয়ে সংরক্ষণ করুন।"],
        ["Enter your NEW TonKeeper address", "Введите НОВЫЙ адрес TonKeeper", "أدخل عنوان TonKeeper الجديد", "Introduce tu NUEVA dirección de TonKeeper", "अपना नया TonKeeper पता दर्ज करें", "输入你的新 TonKeeper 地址", "আপনার নতুন TonKeeper ঠিকানা দিন"],
        ["Could not load. Go back and try again.", "Не удалось загрузить. Вернитесь и попробуйте снова.", "تعذّر التحميل. ارجع وحاول مجددًا.", "No se pudo cargar. Vuelve atrás e inténtalo de nuevo.", "लोड नहीं हो सका। वापस जाकर दोबारा कोशिश करें।", "加载失败。请返回重试。", "লোড করা যায়নি। ফিরে গিয়ে আবার চেষ্টা করুন।"],
        ["Enter your TonKeeper address", "Введите адрес TonKeeper", "أدخل عنوان TonKeeper", "Introduce tu dirección de TonKeeper", "अपना TonKeeper पता दर्ज करें", "输入你的 TonKeeper 地址", "আপনার TonKeeper ঠিকানা দিন"],
        ["Withdrawal sent! Processing takes 3 to 48 hours.", "Заявка отправлена! Обработка занимает от 3 до 48 часов.", "تم إرسال السحب! تستغرق المعالجة من 3 إلى 48 ساعة.", "¡Retiro enviado! El proceso tarda de 3 a 48 horas.", "निकासी भेज दी गई! प्रक्रिया में 3 से 48 घंटे लगते हैं।", "提现已提交！处理需要 3 至 48 小时。", "উত্তোলন পাঠানো হয়েছে! প্রক্রিয়া হতে 3 থেকে 48 ঘণ্টা লাগে।"],
        ["Request sent to admin", "Запрос отправлен администратору", "تم إرسال الطلب إلى المشرف", "Solicitud enviada al administrador", "अनुरोध एडमिन को भेजा गया", "请求已发送给管理员", "অনুরোধ অ্যাডমিনের কাছে পাঠানো হয়েছে"],
        ["Wallet updated", "Кошелёк обновлён", "تم تحديث المحفظة", "Billetera actualizada", "वॉलेट अपडेट हो गया", "钱包已更新", "ওয়ালেট আপডেট হয়েছে"],
        ["Clipboard is empty", "Буфер обмена пуст", "الحافظة فارغة", "El portapapeles está vacío", "क्लिपबोर्ड खाली है", "剪贴板为空", "ক্লিপবোর্ড খালি"],
        ["Press and hold the box, then tap Paste", "Нажмите и удерживайте поле, затем выберите «Вставить»", "اضغط مطولًا على الحقل ثم اختر «لصق»", "Mantén pulsado el campo y toca Pegar", "बॉक्स को दबाए रखें, फिर पेस्ट पर टैप करें", "长按输入框，然后点击“粘贴”", "বক্সে চেপে ধরে রাখুন, তারপর পেস্টে ট্যাপ করুন"],
        ["Transactions", "Транзакции", "المعاملات", "Transacciones", "लेन-देन", "交易记录", "লেনদেন"],
        ["No transactions yet", "Транзакций пока нет", "لا توجد معاملات بعد", "Aún no hay transacciones", "अभी कोई लेन-देन नहीं", "暂无交易", "এখনও কোনো লেনদেন নেই"],
        ["Could not load", "Не удалось загрузить", "تعذّر التحميل", "No se pudo cargar", "लोड नहीं हो सका", "无法加载", "লোড করা যায়নি"],
        ["Paid", "Выплачено", "مدفوع", "Pagado", "भुगतान हुआ", "已支付", "পরিশোধিত"],
        ["Refunded", "Возвращено", "مُسترد", "Reembolsado", "वापस किया गया", "已退款", "ফেরত দেওয়া হয়েছে"],
        ["Pending", "В ожидании", "قيد الانتظار", "Pendiente", "लंबित", "待处理", "মুলতুবি"],
        ["✨ Create a task", "✨ Создать задание", "✨ إنشاء مهمة", "✨ Crear una tarea", "✨ टास्क बनाएँ", "✨ 创建任务", "✨ টাস্ক তৈরি করুন"],
        ["What kind of task?", "Какое задание?", "ما نوع المهمة؟", "¿Qué tipo de tarea?", "किस तरह का टास्क?", "什么类型的任务？", "কী ধরনের টাস্ক?"],
        ["Best", "Лучший", "الأفضل", "Mejor", "सर्वश्रेष्ठ", "推荐", "সেরা"],
        ["Channel / Group join", "Вступление в канал / группу", "الانضمام إلى قناة / مجموعة", "Unirse a canal / grupo", "चैनल / ग्रुप जॉइन", "加入频道 / 群组", "চ্যানেল / গ্রুপ জয়েন"],
        ["Telegram checks the join. 100% real.", "Telegram проверяет вступление. 100% реально.", "يتحقق تيليجرام من الانضمام. حقيقي 100%.", "Telegram verifica la unión. 100% real.", "Telegram जॉइन की जाँच करता है। 100% असली।", "Telegram 会验证加入情况。100% 真实。", "Telegram জয়েন যাচাই করে। 100% আসল।"],
        ["Mini App / Link", "Мини-приложение / ссылка", "تطبيق مصغّر / رابط", "Mini App / enlace", "मिनी ऐप / लिंक", "小程序 / 链接", "মিনি অ্যাপ / লিঙ্ক"],
        ["Users open your link and wait.", "Пользователи открывают ссылку и ждут.", "يفتح المستخدمون رابطك وينتظرون.", "Los usuarios abren tu enlace y esperan.", "उपयोगकर्ता आपका लिंक खोलकर प्रतीक्षा करते हैं।", "用户打开你的链接并等待。", "ব্যবহারকারীরা আপনার লিঙ্ক খুলে অপেক্ষা করে।"],
        ["Task title", "Название задания", "عنوان المهمة", "Título de la tarea", "टास्क का शीर्षक", "任务标题", "টাস্কের শিরোনাম"],
        ["e.g. Join my channel", "напр. Вступите в мой канал", "مثال: انضم إلى قناتي", "p. ej. Únete a mi canal", "जैसे: मेरा चैनल जॉइन करें", "例如：加入我的频道", "যেমন: আমার চ্যানেলে জয়েন করুন"],
        ["Channel or group @username", "@username канала или группы", "@username القناة أو المجموعة", "@usuario del canal o grupo", "चैनल या ग्रुप का @username", "频道或群组的 @用户名", "চ্যানেল বা গ্রুপের @username"],
        ["Verify bot", "Проверить бота", "تحقّق من البوت", "Verificar bot", "बॉट सत्यापित करें", "验证机器人", "বট যাচাই করুন"],
        ["1. Add @TonEdge_play_bot as an admin of your channel or group.", "1. Добавьте @TonEdge_play_bot администратором в ваш канал или группу.", "1. أضف @TonEdge_play_bot كمشرف في قناتك أو مجموعتك.", "1. Añade @TonEdge_play_bot como administrador de tu canal o grupo.", "1. अपने चैनल या ग्रुप में @TonEdge_play_bot को एडमिन बनाएँ।", "1. 将 @TonEdge_play_bot 添加为你频道或群组的管理员。", "1. আপনার চ্যানেল বা গ্রুপে @TonEdge_play_bot কে অ্যাডমিন হিসেবে যোগ করুন।"],
        ["2. Tap Verify bot. You cannot pay before it passes.", "2. Нажмите «Проверить бота». Оплата невозможна, пока проверка не пройдена.", "2. اضغط «تحقّق من البوت». لا يمكنك الدفع قبل اجتياز التحقق.", "2. Toca Verificar bot. No puedes pagar hasta que pase.", "2. बॉट सत्यापित करें पर टैप करें। सत्यापन पास होने से पहले आप भुगतान नहीं कर सकते।", "2. 点击“验证机器人”。验证通过前无法付款。", "2. বট যাচাই করুন-এ ট্যাপ করুন। যাচাই না হওয়া পর্যন্ত পেমেন্ট করা যাবে না।"],
        ["Link (https://...)", "Ссылка (https://...)", "الرابط (https://...)", "Enlace (https://...)", "लिंक (https://...)", "链接 (https://...)", "লিঙ্ক (https://...)"],
        ["How many people?", "Сколько человек?", "كم عدد الأشخاص؟", "¿Cuántas personas?", "कितने लोग?", "多少人？", "কত জন?"],
        ["people", "чел.", "شخص", "personas", "लोग", "人", "জন"],
        ["Continue to payment", "Перейти к оплате", "المتابعة إلى الدفع", "Continuar al pago", "भुगतान पर जाएँ", "继续付款", "পেমেন্টে যান"],
        ["My tasks", "Мои задания", "مهامي", "Mis tareas", "मेरे टास्क", "我的任务", "আমার টাস্ক"],
        ["No tasks yet", "Заданий пока нет", "لا توجد مهام بعد", "Aún no hay tareas", "अभी कोई टास्क नहीं", "暂无任务", "এখনও কোনো টাস্ক নেই"],
        ["Every person who finishes your task gets {0} MM$ from us. Your task goes live after a quick admin check.", "Каждый, кто выполнит ваше задание, получит от нас {0} MM$. Задание запускается после быстрой проверки администратором.", "كل شخص يُنهي مهمتك يحصل منا على {0} MM$. تُنشر مهمتك بعد مراجعة سريعة من المشرف.", "Cada persona que complete tu tarea recibe {0} MM$ de nuestra parte. Tu tarea se publica tras una revisión rápida del administrador.", "आपका टास्क पूरा करने वाले हर व्यक्ति को हमारी ओर से {0} MM$ मिलते हैं। एडमिन की त्वरित जाँच के बाद आपका टास्क लाइव हो जाता है।", "每位完成你任务的用户都会从我们这里获得 {0} MM$。管理员快速审核后，你的任务即会上线。", "আপনার টাস্ক সম্পন্ন করা প্রত্যেক ব্যক্তি আমাদের কাছ থেকে {0} MM$ পাবেন। অ্যাডমিনের দ্রুত যাচাইয়ের পর আপনার টাস্ক লাইভ হবে।"],
        ["{0}/{1} · 🟢 live", "{0}/{1} · 🟢 активно", "{0}/{1} · 🟢 نشطة", "{0}/{1} · 🟢 activa", "{0}/{1} · 🟢 लाइव", "{0}/{1} · 🟢 进行中", "{0}/{1} · 🟢 লাইভ"],
        ["{0}/{1} · ✅ finished", "{0}/{1} · ✅ завершено", "{0}/{1} · ✅ مكتملة", "{0}/{1} · ✅ finalizada", "{0}/{1} · ✅ पूरा हुआ", "{0}/{1} · ✅ 已完成", "{0}/{1} · ✅ সমাপ্ত"],
        ["{0}/{1} · ❌ rejected", "{0}/{1} · ❌ отклонено", "{0}/{1} · ❌ مرفوضة", "{0}/{1} · ❌ rechazada", "{0}/{1} · ❌ अस्वीकृत", "{0}/{1} · ❌ 已拒绝", "{0}/{1} · ❌ প্রত্যাখ্যাত"],
        ["{0}/{1} · ⏳ in review", "{0}/{1} · ⏳ на проверке", "{0}/{1} · ⏳ قيد المراجعة", "{0}/{1} · ⏳ en revisión", "{0}/{1} · ⏳ समीक्षा में", "{0}/{1} · ⏳ 审核中", "{0}/{1} · ⏳ যাচাইয়ে আছে"],
        ["Send exactly", "Отправьте ровно", "أرسل بالضبط", "Envía exactamente", "ठीक यह भेजें", "请准确发送", "ঠিক এটি পাঠান"],
        ["to:", "на адрес:", "إلى:", "a:", "इस पते पर:", "到：", "এই ঠিকানায়:"],
        ["Comment / memo (REQUIRED):", "Комментарий / memo (ОБЯЗАТЕЛЬНО):", "التعليق / memo (إلزامي):", "Comentario / memo (OBLIGATORIO):", "कमेंट / मेमो (अनिवार्य):", "备注 / memo（必填）：", "মন্তব্য / মেমো (আবশ্যক):"],
        ["Without the memo your payment cannot be matched.", "Без memo ваш платёж невозможно сопоставить.", "بدون memo لا يمكن مطابقة دفعتك.", "Sin el memo no se puede identificar tu pago.", "मेमो के बिना आपका भुगतान मिलान नहीं हो पाएगा।", "没有 memo，你的付款将无法匹配。", "মেমো ছাড়া আপনার পেমেন্ট মেলানো যাবে না।"],
        ["Open Tonkeeper", "Открыть Tonkeeper", "افتح Tonkeeper", "Abrir Tonkeeper", "Tonkeeper खोलें", "打开 Tonkeeper", "Tonkeeper খুলুন"],
        ["⏳ Waiting for payment...", "⏳ Ожидание оплаты...", "⏳ بانتظار الدفع...", "⏳ Esperando el pago...", "⏳ भुगतान की प्रतीक्षा...", "⏳ 等待付款...", "⏳ পেমেন্টের অপেক্ষায়..."],
        ["Cancel order", "Отменить заказ", "إلغاء الطلب", "Cancelar pedido", "ऑर्डर रद्द करें", "取消订单", "অর্ডার বাতিল করুন"],
        ["✅ Payment confirmed! Your task is waiting for admin review.", "✅ Оплата подтверждена! Задание ожидает проверки администратором.", "✅ تم تأكيد الدفع! مهمتك بانتظار مراجعة المشرف.", "✅ ¡Pago confirmado! Tu tarea espera la revisión del administrador.", "✅ भुगतान की पुष्टि हुई! आपका टास्क एडमिन की समीक्षा की प्रतीक्षा में है।", "✅ 付款已确认！你的任务正在等待管理员审核。", "✅ পেমেন্ট নিশ্চিত হয়েছে! আপনার টাস্ক অ্যাডমিনের যাচাইয়ের অপেক্ষায়।"],
        ["⌛ Order expired. Create a new order. (If you already paid, contact support.)", "⌛ Заказ истёк. Создайте новый. (Если вы уже оплатили, свяжитесь с поддержкой.)", "⌛ انتهت صلاحية الطلب. أنشئ طلبًا جديدًا. (إذا دفعت بالفعل، تواصل مع الدعم.)", "⌛ El pedido expiró. Crea uno nuevo. (Si ya pagaste, contacta con soporte.)", "⌛ ऑर्डर की समय सीमा खत्म हो गई। नया ऑर्डर बनाएँ। (अगर आप भुगतान कर चुके हैं, तो सपोर्ट से संपर्क करें।)", "⌛ 订单已过期。请创建新订单。（如已付款，请联系客服。）", "⌛ অর্ডারের মেয়াদ শেষ। নতুন অর্ডার তৈরি করুন। (আগেই পেমেন্ট করে থাকলে সাপোর্টে যোগাযোগ করুন।)"],
        ["Payment confirmed", "Оплата подтверждена", "تم تأكيد الدفع", "Pago confirmado", "भुगतान की पुष्टि हुई", "付款已确认", "পেমেন্ট নিশ্চিত হয়েছে"],
        ["✅ The bot is admin in", "✅ Бот — администратор:", "✅ البوت مشرف في:", "✅ El bot es administrador en:", "✅ बॉट एडमिन है:", "✅ 机器人已是管理员：", "✅ বট অ্যাডমিন আছে:"],
        ["Network error", "Ошибка сети", "خطأ في الشبكة", "Error de red", "नेटवर्क त्रुटि", "网络错误", "নেটওয়ার্ক ত্রুটি"],
        ["Network error — try again.", "Ошибка сети — попробуйте снова.", "خطأ في الشبكة — حاول مرة أخرى.", "Error de red — inténtalo de nuevo.", "नेटवर्क त्रुटि — दोबारा कोशिश करें।", "网络错误——请重试。", "নেটওয়ার্ক ত্রুটি — আবার চেষ্টা করুন।"],
        ["Failed", "Не удалось", "فشل", "Error", "विफल", "失败", "ব্যর্থ"],
        ["Try again", "Повторить", "حاول مجددًا", "Intentar de nuevo", "दोबारा कोशिश करें", "重试", "আবার চেষ্টা করুন"],
        ["Try again later.", "Попробуйте позже.", "حاول لاحقًا.", "Inténtalo más tarde.", "बाद में दोबारा कोशिश करें।", "请稍后再试。", "পরে আবার চেষ্টা করুন।"],
        ["Enter your channel or group @username first", "Сначала введите @username канала или группы", "أدخل @username القناة أو المجموعة أولًا", "Primero introduce el @usuario del canal o grupo", "पहले चैनल या ग्रुप का @username दर्ज करें", "请先输入频道或群组的 @用户名", "আগে চ্যানেল বা গ্রুপের @username দিন"],
        ["Enter your channel or group @username", "Введите @username канала или группы", "أدخل @username القناة أو المجموعة", "Introduce el @usuario del canal o grupo", "चैनल या ग्रुप का @username दर्ज करें", "输入频道或群组的 @用户名", "চ্যানেল বা গ্রুপের @username দিন"],
        ["Enter a task title", "Введите название задания", "أدخل عنوان المهمة", "Introduce un título para la tarea", "टास्क का शीर्षक दर्ज करें", "请输入任务标题", "টাস্কের শিরোনাম দিন"],
        ["Tap Verify bot first", "Сначала нажмите «Проверить бота»", "اضغط «تحقّق من البوت» أولًا", "Primero toca Verificar bot", "पहले बॉट सत्यापित करें पर टैप करें", "请先点击“验证机器人”", "আগে বট যাচাই করুন-এ ট্যাপ করুন"],
        ["Enter a valid https:// link", "Введите корректную ссылку https://", "أدخل رابط https:// صالحًا", "Introduce un enlace https:// válido", "मान्य https:// लिंक दर्ज करें", "请输入有效的 https:// 链接", "একটি বৈধ https:// লিঙ্ক দিন"],
        ["Enter a 6-digit code", "Введите 6-значный код", "أدخل رمزًا من 6 أرقام", "Introduce un código de 6 dígitos", "6 अंकों का कोड दर्ज करें", "请输入 6 位代码", "6 সংখ্যার কোড দিন"],
        ["Invalid or expired code", "Неверный или просроченный код", "رمز غير صالح أو منتهي الصلاحية", "Código no válido o caducado", "अमान्य या समाप्त कोड", "代码无效或已过期", "কোড অবৈধ বা মেয়াদোত্তীর্ণ"],
        ["Invalid link", "Недействительная ссылка", "رابط غير صالح", "Enlace no válido", "अमान्य लिंक", "链接无效", "অবৈধ লিঙ্ক"],
        ["Invalid channel name", "Недействительное имя канала", "اسم قناة غير صالح", "Nombre de canal no válido", "अमान्य चैनल नाम", "频道名称无效", "অবৈধ চ্যানেলের নাম"],
        ["The bot is not an admin there. Add it and verify again.", "Бот там не администратор. Добавьте его и проверьте снова.", "البوت ليس مشرفًا هناك. أضفه وتحقّق مجددًا.", "El bot no es administrador allí. Añádelo y verifica de nuevo.", "बॉट वहाँ एडमिन नहीं है। उसे जोड़ें और फिर सत्यापित करें।", "机器人不是那里的管理员。请添加后重新验证。", "বটটি সেখানে অ্যাডমিন নয়। এটি যোগ করে আবার যাচাই করুন।"],
        ["Title too long", "Слишком длинное название", "العنوان طويل جدًا", "Título demasiado largo", "शीर्षक बहुत लंबा है", "标题太长", "শিরোনাম অনেক লম্বা"],
        ["Account under review", "Аккаунт на проверке", "الحساب قيد المراجعة", "Cuenta en revisión", "अकाउंट की समीक्षा चल रही है", "账号审核中", "অ্যাকাউন্ট যাচাইয়ে আছে"],
        ["Payments not set up yet", "Платежи ещё не настроены", "لم يتم إعداد المدفوعات بعد", "Los pagos aún no están configurados", "भुगतान अभी सेट नहीं हैं", "付款尚未设置", "পেমেন্ট এখনও সেট করা হয়নি"],
        ["The bot is not an admin there yet. Add @TonEdge_play_bot as admin, then try again.", "Бот там ещё не администратор. Добавьте @TonEdge_play_bot как администратора и повторите.", "البوت ليس مشرفًا هناك بعد. أضف @TonEdge_play_bot كمشرف ثم حاول مجددًا.", "El bot aún no es administrador allí. Añade a @TonEdge_play_bot como administrador y vuelve a intentarlo.", "बॉट अभी वहाँ एडमिन नहीं है। @TonEdge_play_bot को एडमिन बनाएँ, फिर दोबारा कोशिश करें।", "机器人还不是那里的管理员。请将 @TonEdge_play_bot 添加为管理员后重试。", "বটটি এখনও সেখানে অ্যাডমিন নয়। @TonEdge_play_bot কে অ্যাডমিন করুন, তারপর আবার চেষ্টা করুন।"],
        ["That @username does not look right.", "Этот @username выглядит неверно.", "يبدو أن @username هذا غير صحيح.", "Ese @usuario no parece correcto.", "यह @username सही नहीं लगता।", "该 @用户名 似乎不正确。", "এই @username ঠিক মনে হচ্ছে না।"],
        ["Could not check right now. Try again.", "Сейчас не удаётся проверить. Попробуйте снова.", "تعذّر التحقق الآن. حاول مجددًا.", "No se pudo comprobar ahora. Inténtalo de nuevo.", "अभी जाँच नहीं हो सकी। दोबारा कोशिश करें।", "暂时无法检查，请重试。", "এখন যাচাই করা যায়নি। আবার চেষ্টা করুন।"],
        ["No ad available right now. Try again in a moment.", "Сейчас нет доступной рекламы. Попробуйте через минуту.", "لا يتوفر إعلان حاليًا. حاول بعد قليل.", "No hay anuncios disponibles ahora. Inténtalo en un momento.", "अभी कोई विज्ञापन उपलब्ध नहीं है। थोड़ी देर में दोबारा कोशिश करें।", "暂无可用广告，请稍后再试。", "এখন কোনো বিজ্ঞাপন নেই। একটু পরে আবার চেষ্টা করুন।"],
        ["Reward failed", "Не удалось получить награду", "فشل الحصول على المكافأة", "Error al otorgar la recompensa", "इनाम नहीं मिल सका", "奖励发放失败", "পুরস্কার ব্যর্থ হয়েছে"],
        ["Verifying ad…", "Проверка рекламы…", "جارٍ التحقق من الإعلان…", "Verificando anuncio…", "विज्ञापन सत्यापित हो रहा है…", "正在验证广告…", "বিজ্ঞাপন যাচাই হচ্ছে…"],
        ["Verifying task…", "Проверка задания…", "جارٍ التحقق من المهمة…", "Verificando tarea…", "टास्क सत्यापित हो रहा है…", "正在验证任务…", "টাস্ক যাচাই হচ্ছে…"],
        ["Adsgram did not confirm this ad yet. Please try again.", "Adsgram ещё не подтвердил эту рекламу. Попробуйте снова.", "لم يؤكد Adsgram هذا الإعلان بعد. حاول مرة أخرى.", "Adsgram aún no confirmó este anuncio. Inténtalo de nuevo.", "Adsgram ने अभी तक इस विज्ञापन की पुष्टि नहीं की। कृपया दोबारा कोशिश करें।", "Adsgram 尚未确认该广告，请重试。", "Adsgram এখনও এই বিজ্ঞাপন নিশ্চিত করেনি। অনুগ্রহ করে আবার চেষ্টা করুন।"],
        ["Watch the full ad to earn the reward.", "Досмотрите рекламу до конца, чтобы получить награду.", "شاهد الإعلان كاملًا لتحصل على المكافأة.", "Mira el anuncio completo para ganar la recompensa.", "इनाम पाने के लिए पूरा विज्ञापन देखें।", "请看完整条广告以获得奖励。", "পুরস্কার পেতে পুরো বিজ্ঞাপন দেখুন।"],
        ["Wait a few seconds before the next ad.", "Подождите несколько секунд перед следующей рекламой.", "انتظر بضع ثوانٍ قبل الإعلان التالي.", "Espera unos segundos antes del siguiente anuncio.", "अगले विज्ञापन से पहले कुछ सेकंड प्रतीक्षा करें।", "请等待几秒后再看下一条广告。", "পরের বিজ্ঞাপনের আগে কয়েক সেকেন্ড অপেক্ষা করুন।"],
        ["Your account is under review.", "Ваш аккаунт на проверке.", "حسابك قيد المراجعة.", "Tu cuenta está en revisión.", "आपके अकाउंट की समीक्षा चल रही है।", "你的账号正在审核中。", "আপনার অ্যাকাউন্ট যাচাইয়ে আছে।"],
        ["Ad session invalid — try again.", "Сеанс рекламы недействителен — попробуйте снова.", "جلسة الإعلان غير صالحة — حاول مجددًا.", "Sesión de anuncio no válida — inténtalo de nuevo.", "विज्ञापन सेशन अमान्य है — दोबारा कोशिश करें।", "广告会话无效——请重试。", "বিজ্ঞাপন সেশন অবৈধ — আবার চেষ্টা করুন।"],
        ["Ad session expired — try again.", "Сеанс рекламы истёк — попробуйте снова.", "انتهت جلسة الإعلان — حاول مجددًا.", "La sesión del anuncio expiró — inténtalo de nuevo.", "विज्ञापन सेशन समाप्त हो गया — दोबारा कोशिश करें।", "广告会话已过期——请重试。", "বিজ্ঞাপন সেশনের মেয়াদ শেষ — আবার চেষ্টা করুন।"],
        ["Ad session missing — try again.", "Сеанс рекламы не найден — попробуйте снова.", "جلسة الإعلان مفقودة — حاول مجددًا.", "Falta la sesión del anuncio — inténtalo de nuevo.", "विज्ञापन सेशन नहीं मिला — दोबारा कोशिश करें।", "缺少广告会话——请重试。", "বিজ্ঞাপন সেশন পাওয়া যায়নি — আবার চেষ্টা করুন।"],
        ["Not ready yet", "Ещё не готово", "لم يجهز بعد", "Aún no está listo", "अभी तैयार नहीं", "尚未就绪", "এখনও প্রস্তুত নয়"],
        ["Not completed yet", "Ещё не выполнено", "لم يكتمل بعد", "Aún no completado", "अभी पूरा नहीं हुआ", "尚未完成", "এখনও সম্পন্ন হয়নি"],
        ["You have not joined yet. Join first, then tap Verify.", "Вы ещё не вступили. Сначала вступите, затем нажмите «Проверить».", "لم تنضم بعد. انضم أولًا ثم اضغط «تحقّق».", "Aún no te has unido. Únete primero y luego toca Verificar.", "आपने अभी जॉइन नहीं किया है। पहले जॉइन करें, फिर सत्यापित करें पर टैप करें।", "你还没有加入。请先加入，然后点击“验证”。", "আপনি এখনও জয়েন করেননি। আগে জয়েন করুন, তারপর যাচাই করুন-এ ট্যাপ করুন।"],
        ["Wait a few more seconds, then claim.", "Подождите ещё несколько секунд, затем получите награду.", "انتظر بضع ثوانٍ أخرى ثم استلم.", "Espera unos segundos más y luego reclama.", "कुछ सेकंड और प्रतीक्षा करें, फिर क्लेम करें।", "请再等几秒，然后领取。", "আরও কয়েক সেকেন্ড অপেক্ষা করুন, তারপর ক্লেম করুন।"],
        ["That took too long. Tap Start again.", "Это заняло слишком много времени. Нажмите «Начать» снова.", "استغرق ذلك وقتًا طويلًا. اضغط «ابدأ» مجددًا.", "Tardó demasiado. Toca Iniciar de nuevo.", "इसमें बहुत समय लग गया। फिर से शुरू करें पर टैप करें।", "耗时过长。请再次点击“开始”。", "অনেক সময় লেগে গেছে। আবার শুরু করুন-এ ট্যাপ করুন।"],
        ["Already used. Tap Start again.", "Уже использовано. Нажмите «Начать» снова.", "تم استخدامه بالفعل. اضغط «ابدأ» مجددًا.", "Ya usado. Toca Iniciar de nuevo.", "पहले ही इस्तेमाल हो चुका। फिर से शुरू करें पर टैप करें।", "已使用。请再次点击“开始”。", "ইতিমধ্যে ব্যবহৃত। আবার শুরু করুন-এ ট্যাপ করুন।"],
        ["Tap Start again.", "Нажмите «Начать» снова.", "اضغط «ابدأ» مجددًا.", "Toca Iniciar de nuevo.", "फिर से शुरू करें पर टैप करें।", "请再次点击“开始”。", "আবার শুরু করুন-এ ট্যাপ করুন।"],
        ["Adsgram task is not available right now.", "Задание Adsgram сейчас недоступно.", "مهمة Adsgram غير متاحة حاليًا.", "La tarea de Adsgram no está disponible ahora.", "Adsgram टास्क अभी उपलब्ध नहीं है।", "Adsgram 任务暂不可用。", "Adsgram টাস্ক এখন পাওয়া যাচ্ছে না।"],
        ["No Adsgram task available right now. Check back later.", "Сейчас нет заданий Adsgram. Загляните позже.", "لا توجد مهمة Adsgram متاحة حاليًا. عُد لاحقًا.", "No hay tareas de Adsgram ahora. Vuelve más tarde.", "अभी कोई Adsgram टास्क उपलब्ध नहीं है। बाद में देखें।", "暂无 Adsgram 任务，请稍后再来。", "এখন কোনো Adsgram টাস্ক নেই। পরে আবার দেখুন।"],
        ["Could not load the task. Try again later.", "Не удалось загрузить задание. Попробуйте позже.", "تعذّر تحميل المهمة. حاول لاحقًا.", "No se pudo cargar la tarea. Inténtalo más tarde.", "टास्क लोड नहीं हो सका। बाद में दोबारा कोशिश करें।", "无法加载任务，请稍后再试。", "টাস্ক লোড করা যায়নি। পরে আবার চেষ্টা করুন।"],
        ["Session too long. Restart the app to get new tasks.", "Сессия слишком долгая. Перезапустите приложение, чтобы получить новые задания.", "الجلسة طويلة جدًا. أعد تشغيل التطبيق للحصول على مهام جديدة.", "Sesión demasiado larga. Reinicia la app para obtener nuevas tareas.", "सेशन बहुत लंबा हो गया। नए टास्क पाने के लिए ऐप फिर से शुरू करें।", "会话时间过长。请重启应用以获取新任务。", "সেশন অনেক দীর্ঘ হয়েছে। নতুন টাস্ক পেতে অ্যাপ রিস্টার্ট করুন।"],
        ["Offline — showing your last saved balance", "Нет сети — показан последний сохранённый баланс", "غير متصل — يتم عرض آخر رصيد محفوظ", "Sin conexión — mostrando tu último saldo guardado", "ऑफ़लाइन — आपका आखिरी सेव किया हुआ बैलेंस दिख रहा है", "离线——显示你上次保存的余额", "অফলাইন — আপনার সর্বশেষ সংরক্ষিত ব্যালেন্স দেখানো হচ্ছে"],
        ["Could not reach the server. Check your internet and try again.", "Не удалось связаться с сервером. Проверьте интернет и повторите.", "تعذّر الوصول إلى الخادم. تحقق من الإنترنت وحاول مجددًا.", "No se pudo conectar con el servidor. Revisa tu internet e inténtalo de nuevo.", "सर्वर से संपर्क नहीं हो सका। इंटरनेट जाँचें और दोबारा कोशिश करें।", "无法连接服务器。请检查网络后重试。", "সার্ভারের সাথে সংযোগ করা যায়নি। ইন্টারনেট পরীক্ষা করে আবার চেষ্টা করুন।"],
        ["No connection to server", "Нет соединения с сервером", "لا يوجد اتصال بالخادم", "Sin conexión con el servidor", "सर्वर से कनेक्शन नहीं", "无法连接服务器", "সার্ভারের সাথে সংযোগ নেই"],
        ["Server error", "Ошибка сервера", "خطأ في الخادم", "Error del servidor", "सर्वर त्रुटि", "服务器错误", "সার্ভার ত্রুটি"],
        ["Account banned", "Аккаунт заблокирован", "تم حظر الحساب", "Cuenta bloqueada", "अकाउंट बैन है", "账号已被封禁", "অ্যাকাউন্ট ব্যান করা হয়েছে"],
        ["This account is banned.", "Этот аккаунт заблокирован.", "هذا الحساب محظور.", "Esta cuenta está bloqueada.", "यह अकाउंट बैन है।", "此账号已被封禁。", "এই অ্যাকাউন্ট ব্যান করা হয়েছে।"],
        ["This app only works inside Telegram", "Это приложение работает только внутри Telegram", "يعمل هذا التطبيق داخل تيليجرام فقط", "Esta app solo funciona dentro de Telegram", "यह ऐप केवल Telegram के अंदर चलता है", "此应用仅可在 Telegram 内使用", "এই অ্যাপ শুধু Telegram এর ভেতরে কাজ করে"],
        ["Open via @TonEdge_play_bot", "Откройте через @TonEdge_play_bot", "افتحه عبر @TonEdge_play_bot", "Ábrelo desde @TonEdge_play_bot", "@TonEdge_play_bot के ज़रिए खोलें", "请通过 @TonEdge_play_bot 打开", "@TonEdge_play_bot এর মাধ্যমে খুলুন"],
        ["IP Already In Use", "IP-адрес уже используется", "عنوان IP مستخدم بالفعل", "IP ya en uso", "IP पहले से उपयोग में है", "IP 已被使用", "IP আগেই ব্যবহৃত হচ্ছে"],
        ["This internet connection is already being used by another Gram Edge Farm account.", "Это интернет-соединение уже используется другим аккаунтом Gram Edge Farm.", "اتصال الإنترنت هذا مستخدم بالفعل من حساب Gram Edge Farm آخر.", "Esta conexión a internet ya la usa otra cuenta de Gram Edge Farm.", "यह इंटरनेट कनेक्शन पहले से किसी दूसरे Gram Edge Farm अकाउंट द्वारा इस्तेमाल हो रहा है।", "此网络已被另一个 Gram Edge Farm 账号使用。", "এই ইন্টারনেট সংযোগ ইতিমধ্যে অন্য একটি Gram Edge Farm অ্যাকাউন্ট ব্যবহার করছে।"],
        ["Please switch your VPN or internet connection and refresh the Mini App.", "Смените VPN или интернет-соединение и обновите мини-приложение.", "يرجى تغيير الـ VPN أو اتصال الإنترنت ثم تحديث التطبيق المصغّر.", "Cambia tu VPN o tu conexión a internet y actualiza la Mini App.", "कृपया अपना VPN या इंटरनेट कनेक्शन बदलें और मिनी ऐप रीफ़्रेश करें।", "请更换 VPN 或网络连接，然后刷新小程序。", "অনুগ্রহ করে VPN বা ইন্টারনেট সংযোগ বদলান এবং মিনি অ্যাপ রিফ্রেশ করুন।"],
        ["CURRENTLY USED BY", "СЕЙЧАС ИСПОЛЬЗУЕТ", "يستخدمه حاليًا", "EN USO POR", "वर्तमान में उपयोग कर रहा है", "当前使用者", "বর্তমানে ব্যবহার করছেন"],
        ["🔄 I've switched — try again", "🔄 Я сменил(а) — повторить", "🔄 لقد غيّرت الاتصال — حاول مجددًا", "🔄 Ya cambié — intentar de nuevo", "🔄 मैंने बदल लिया — दोबारा कोशिश करें", "🔄 我已切换——重试", "🔄 আমি বদলেছি — আবার চেষ্টা করুন"],
        ["Use my account on this connection instead ({0} left)", "Использовать мой аккаунт на этом соединении ({0} осталось)", "استخدم حسابي على هذا الاتصال بدلًا من ذلك (المتبقي {0})", "Usar mi cuenta en esta conexión (quedan {0})", "इसके बजाय इस कनेक्शन पर मेरा अकाउंट इस्तेमाल करें ({0} बाकी)", "改为在此网络上使用我的账号（剩余 {0} 次）", "এর বদলে এই সংযোগে আমার অ্যাকাউন্ট ব্যবহার করুন ({0} বাকি)"],
        ["You've used both account-switches available on this connection. Please connect from a different network to continue.", "Вы использовали оба доступных переключения аккаунта на этом соединении. Подключитесь из другой сети, чтобы продолжить.", "لقد استخدمت كلا التبديلين المتاحين لهذا الاتصال. يرجى الاتصال من شبكة مختلفة للمتابعة.", "Has usado los dos cambios de cuenta disponibles en esta conexión. Conéctate desde otra red para continuar.", "आपने इस कनेक्शन पर उपलब्ध दोनों अकाउंट-स्विच इस्तेमाल कर लिए हैं। जारी रखने के लिए किसी दूसरे नेटवर्क से जुड़ें।", "你已用完此网络上可用的两次账号切换。请使用其他网络继续。", "আপনি এই সংযোগে থাকা দুটি অ্যাকাউন্ট-সুইচই ব্যবহার করে ফেলেছেন। চালিয়ে যেতে অন্য নেটওয়ার্ক থেকে যুক্ত হন।"],
        ["Sharing a connection with someone you know? Ask them, or contact support.", "Делите соединение со знакомым? Попросите его сменить сеть или свяжитесь с поддержкой.", "هل تشارك الاتصال مع شخص تعرفه؟ اطلب منه ذلك أو تواصل مع الدعم.", "¿Compartes la conexión con alguien que conoces? Pídele que cambie o contacta con soporte.", "क्या आप किसी जानकार के साथ कनेक्शन साझा करते हैं? उनसे कहें, या सपोर्ट से संपर्क करें।", "与熟人共用同一网络？请让对方更换，或联系客服。", "পরিচিত কারও সাথে সংযোগ শেয়ার করছেন? তাদের বলুন, অথবা সাপোর্টে যোগাযোগ করুন।"],
        ["⚠️ Warning: switching will reset THIS account's MM$ balance to 0, and this can only be done {0} more time(s) ever. Continue?", "⚠️ Внимание: переключение обнулит баланс MM$ ЭТОГО аккаунта, и это можно сделать ещё только {0} раз(а). Продолжить?", "⚠️ تحذير: سيؤدي التبديل إلى تصفير رصيد MM$ لهذا الحساب، ولا يمكن فعل ذلك إلا {0} مرة/مرات إضافية. هل تريد المتابعة؟", "⚠️ Aviso: cambiar pondrá a 0 el saldo de MM$ de ESTA cuenta y solo podrás hacerlo {0} vez/veces más. ¿Continuar?", "⚠️ चेतावनी: स्विच करने से इस अकाउंट का MM$ बैलेंस 0 हो जाएगा, और यह केवल {0} बार और किया जा सकता है। जारी रखें?", "⚠️ 警告：切换会将此账号的 MM$ 余额清零，且此操作最多还能进行 {0} 次。是否继续？", "⚠️ সতর্কতা: সুইচ করলে এই অ্যাকাউন্টের MM$ ব্যালেন্স 0 হয়ে যাবে, এবং এটি আর মাত্র {0} বার করা যাবে। চালিয়ে যাবেন?"],
        ["Are you absolutely sure? This cannot be undone. Your current balance will become 0.", "Вы абсолютно уверены? Это нельзя отменить. Ваш текущий баланс станет равен 0.", "هل أنت متأكد تمامًا؟ لا يمكن التراجع عن هذا. سيصبح رصيدك الحالي 0.", "¿Estás completamente seguro? Esto no se puede deshacer. Tu saldo actual pasará a 0.", "क्या आप पूरी तरह निश्चित हैं? इसे वापस नहीं किया जा सकता। आपका मौजूदा बैलेंस 0 हो जाएगा।", "你确定吗？此操作无法撤销。你当前的余额将变为 0。", "আপনি কি সম্পূর্ণ নিশ্চিত? এটি ফেরানো যাবে না। আপনার বর্তমান ব্যালেন্স 0 হয়ে যাবে।"],
        ["Switch failed", "Не удалось переключить", "فشل التبديل", "Error al cambiar", "स्विच विफल रहा", "切换失败", "সুইচ ব্যর্থ হয়েছে"]
    ];

    // ── engine ─────────────────────────────────────────────────────────────
    function norm(s) { return s.replace(/\s+/g, ' ').trim(); }
    function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

    var EXACT = {}, PATTERNS = {}, MISS = {}, MISS_N = {};
    CODES.forEach(function (c) { EXACT[c] = Object.create(null); PATTERNS[c] = []; MISS[c] = Object.create(null); MISS_N[c] = 0; });
    DICTIONARY.forEach(function (row) {
        var en = norm(row[0]);
        CODES.forEach(function (code, i) {
            var out = row[i + 1];
            if (!out) return; // no translation → stays English
            // Arabic: an en-dash between two numbers renders reversed in RTL text, so write ranges as "{0} إلى {1}".
            if (code === 'ar') out = out.replace(/\{0\}–\{1\}/g, '{0} إلى {1}');
            if (/\{\d+\}/.test(en)) {
                var re = new RegExp('^' + esc(en).replace(/\\\{(\d+)\\\}/g, '(.*?)') + '$', 's');
                PATTERNS[code].push({ re: re, out: out, weight: en.replace(/\{\d+\}/g, '').length });
            } else {
                EXACT[code][en] = out;
            }
        });
    });
    CODES.forEach(function (c) { PATTERNS[c].sort(function (a, b) { return b.weight - a.weight; }); });

    function fill(tpl, m) { return tpl.replace(/\{(\d+)\}/g, function (_, n) { return m[+n + 1] !== undefined ? m[+n + 1] : ''; }); }

    // Translate one English string to `code`. Returns the same string if unknown.
    function tr(text, code) {
        if (code === 'en' || !EXACT[code]) return text;
        var key = norm(text);
        if (!key || !/[A-Za-z]/.test(key)) return text;
        var hit = EXACT[code][key];
        if (hit !== undefined) return hit;
        // timers / numbers like "1h 5m 3s" or "12 Oct 2026": no real words → skip the pattern scan (keeps the 1-second farm timer cheap)
        if (!/[A-Za-z]{2,}/.test(key.replace(/\d+[A-Za-z]\b/g, ''))) return text;
        if (MISS[code][key]) return text;
        var list = PATTERNS[code];
        for (var i = 0; i < list.length; i++) {
            var m = list[i].re.exec(key);
            if (m) return fill(list[i].out, m);
        }
        if (MISS_N[code] > 1500) { MISS[code] = Object.create(null); MISS_N[code] = 0; }
        MISS[code][key] = 1; MISS_N[code]++;
        return text;
    }

    // ── state ──
    var current = 'en';
    function detect() {
        try { var saved = localStorage.getItem(STORAGE_KEY); if (saved && LANGS[saved]) return saved; } catch (e) { /* storage blocked */ }
        try {
            var lc = (window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.initDataUnsafe && window.Telegram.WebApp.initDataUnsafe.user && window.Telegram.WebApp.initDataUnsafe.user.language_code) || navigator.language || 'en';
            lc = String(lc).toLowerCase().slice(0, 2);
            if (LANGS[lc] && lc !== 'en') return lc;
        } catch (e) { /* ignore */ }
        return 'en';
    }

    // ── DOM translation ──
    var TEXT_ORIG = new WeakMap();   // Text node  → { src, out }
    var ATTR_ORIG = new WeakMap();   // Element    → { attr: { src, out } }
    var ATTRS = ['placeholder', 'title', 'aria-label'];
    var SKIP = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEXTAREA: 1 };

    function lead(s) { return s.match(/^\s*/)[0]; }
    function trail(s) { return s.match(/\s*$/)[0]; }

    function doText(node) {
        var p = node.parentNode;
        if (!p || SKIP[p.nodeName]) return;
        var rec = TEXT_ORIG.get(node);
        var val = node.nodeValue;
        var src = (rec && rec.out === val) ? rec.src : val;       // unchanged since we wrote it → keep English source
        if (current === 'en') {
            if (rec && rec.out === val && src !== val) node.nodeValue = src;
            TEXT_ORIG.delete(node);
            return;
        }
        if (!/[A-Za-z]/.test(src)) { if (rec) TEXT_ORIG.delete(node); return; }
        var out = tr(src, current);
        if (out === src) { if (rec) TEXT_ORIG.delete(node); return; }
        var finalVal = lead(src) + out + trail(src);
        TEXT_ORIG.set(node, { src: src, out: finalVal });
        if (node.nodeValue !== finalVal) node.nodeValue = finalVal;
    }

    function doAttr(el, attr) {
        var val = el.getAttribute(attr);
        if (val == null) return;
        var map = ATTR_ORIG.get(el) || {};
        var rec = map[attr];
        var src = (rec && rec.out === val) ? rec.src : val;
        if (current === 'en') {
            if (rec && rec.out === val && src !== val) el.setAttribute(attr, src);
            if (rec) { delete map[attr]; }
            return;
        }
        var out = tr(src, current);
        if (out === src) { if (rec) delete map[attr]; return; }
        map[attr] = { src: src, out: out };
        ATTR_ORIG.set(el, map);
        if (val !== out) el.setAttribute(attr, out);
    }

    function walk(root) {
        if (!root) return;
        if (root.nodeType === 3) { doText(root); return; }
        if (root.nodeType !== 1 || SKIP[root.nodeName]) return;
        ATTRS.forEach(function (a) { if (root.hasAttribute && root.hasAttribute(a)) doAttr(root, a); });
        var w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, null);
        var n;
        while ((n = w.nextNode())) {
            if (n.nodeType === 3) doText(n);
            else if (!SKIP[n.nodeName]) ATTRS.forEach(function (a) { if (n.hasAttribute(a)) doAttr(n, a); });
        }
    }

    var observer = null;
    function startObserver() {
        if (observer || !document.body) return;
        observer = new MutationObserver(function (muts) {
            for (var i = 0; i < muts.length; i++) {
                var m = muts[i];
                if (m.type === 'childList') { for (var j = 0; j < m.addedNodes.length; j++) walk(m.addedNodes[j]); }
                else if (m.type === 'characterData') doText(m.target);
                else if (m.type === 'attributes') doAttr(m.target, m.attributeName);
            }
        });
        observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    }

    function applyDirection() {
        var de = document.documentElement;
        de.setAttribute('lang', current);
        de.setAttribute('dir', LANGS[current].dir);
    }

    var listeners = [];
    function setLang(code, silent) {
        if (!LANGS[code]) code = 'en';
        current = code;
        try { localStorage.setItem(STORAGE_KEY, code); } catch (e) { /* storage blocked */ }
        applyDirection();
        walk(document.body);
        if (!silent) listeners.forEach(function (cb) { try { cb(code); } catch (e) { /* ignore */ } });
    }

    // Translate from JS code — {0}-style args are substituted after lookup.
    function t(key) {
        var args = Array.prototype.slice.call(arguments, 1);
        var out = tr(key, current);
        return out.replace(/\{(\d+)\}/g, function (_, n) { return args[+n] !== undefined ? args[+n] : ''; });
    }

    window.i18n = {
        LANGS: LANGS,
        lang: function () { return current; },
        setLang: setLang,
        onChange: function (cb) { listeners.push(cb); },
        t: t,
        tr: function (s) { return tr(s, current); },
        // Debug helper: after browsing the app in another language, call i18n.missing()
        // in the console to list every visible English string that still has no translation.
        missing: function () {
            var out = {};
            var w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null), n;
            while ((n = w.nextNode())) {
                var p = n.parentNode; if (!p || SKIP[p.nodeName]) continue;
                var rec = TEXT_ORIG.get(n);
                if (rec && rec.out === n.nodeValue) continue;
                var s = norm(n.nodeValue);
                if (/[A-Za-z]{3,}/.test(s) && current !== 'en' && tr(s, current) === s) out[s] = 1;
            }
            return Object.keys(out);
        },
    };

    current = detect();
    applyDirection();
    startObserver();
    walk(document.body);
})();
