// Interface languages of the assistant. The host page picks one (?lang= on /embed); English is the default.
// Answers follow the language of each question, whatever the interface language.

export const LOCALES = ['en', 'fr', 'ar'] as const
export type Locale = (typeof LOCALES)[number]
export const DEFAULT_LOCALE: Locale = 'en'

export function resolveLocale(value: string | null | undefined): Locale {
  const code = value?.toLowerCase().split('-')[0]
  return (LOCALES as readonly string[]).includes(code ?? '') ? (code as Locale) : DEFAULT_LOCALE
}

export function isRtl(locale: Locale): boolean {
  return locale === 'ar'
}

/** Error keys: the voice server's error codes plus the client's own failures. */
export type ErrorKey =
  | 'generic'
  | 'rateLimited'
  | 'sessionExpired'
  | 'unreachable'
  | 'MICROPHONE_DENIED'
  | 'VOICE_UNAVAILABLE'
  | 'VOICE_BUSY'
  | 'CONNECTION_CLOSED'
  | 'QUEUE_TIMEOUT'
  | 'SESSION_TIMEOUT'
  | 'NO_SPEECH'
  | 'STT_FAILED'
  | 'EMPTY_AUDIO'
  | 'AUDIO_TOO_LARGE'
  | 'AI_UNAVAILABLE'
  | 'TTS_FAILED'
  | 'TTS_UNAVAILABLE'
  | 'UNAUTHORIZED'
  | 'TURN_IN_PROGRESS'
  | 'contactExpired'
  | 'contactLimit'
  | 'contactNoEmail'
  | 'contactFailed'

export interface Messages {
  assistantName: string
  readyToHelp: string
  minimize: string
  close: string
  answeringAbout: string
  thisOpportunity: string
  currentOpportunity: string
  exploreOpportunity: string
  suggestions: string[]
  thinking: string
  sources: string
  webSource: string
  pageSource: string
  organizationSource: string
  siteSource: string
  relatedOpportunities: string
  inputPlaceholder: string
  askQuestion: string
  askByVoice: string
  sendVoiceQuestion: string
  sendQuestion: string
  footer: string
  askAi: string
  open: (name: string) => string
  errorTitle: string
  tryAgain: string
  opening: string
  voice: {
    connecting: string
    queued: (position: number | null) => string
    ready: string
    recording: string
    processing: string
    speaking: string
    searchingWeb: string
    readingPage: string
    lookingUpOrganization: string
    skip: string
    end: string
  }
  /** Talk mode: a hands-free conversation (streaming voice). */
  talk: {
    start: string
    connecting: string
    listening: string
    thinking: string
    speaking: string
    you: string
    mute: string
    unmute: string
    end: string
    /** Button when the browser blocks the assistant's voice until a tap (iOS). */
    tapToHear: string
  }
  /** The card for a message to the team drafted by the assistant. */
  contact: {
    subject: string
    message: string
    send: string
    sending: string
    cancel: string
    cancelled: string
    sent: string
    note: string
  }
  /** Steps on the host page planned by the assistant (lib/website-actions.ts). */
  websiteAction: {
    doIt: string
    cancel: string
    cancelled: string
    note: string
    running: string
    stop: string
    done: string
    ops: Record<
      'navigate' | 'click' | 'fill' | 'clear' | 'select' | 'check' | 'open' | 'close' | 'next' | 'previous' | 'go' | 'highlight' | 'focus' | 'wait' | 'scroll' | 'submit' | 'compose',
      string
    >
    /** The values of a scroll step. */
    scroll: Record<'up' | 'down' | 'top' | 'bottom', string>
    /** The window, the target of a page-wide scroll. */
    page: string
    /** Bar shown on phones while an action runs on the page (the widget shrinks to it). */
    acting: string
    failures: Record<'expired' | 'used' | 'confirm' | 'busy' | 'stopped' | 'notFound' | 'unavailable' | 'noPage' | 'generic', string>
  }
  errors: Record<ErrorKey, string>
}

const en: Messages = {
  assistantName: 'Opportunity Assistant',
  readyToHelp: 'Ready to help',
  minimize: 'Minimize assistant',
  close: 'Close assistant',
  answeringAbout: 'Answering about',
  thisOpportunity: 'this opportunity',
  currentOpportunity: 'Current opportunity',
  exploreOpportunity: 'Explore this opportunity',
  suggestions: [
    'What is the application deadline?',
    'Who is eligible?',
    'How much funding is available?',
    'What documents are required?',
    'What are the main objectives?',
    'How do I apply?',
  ],
  thinking: 'Thinking through the opportunity',
  sources: 'Sources',
  webSource: 'Web search',
  pageSource: 'Organizer’s page',
  organizationSource: 'OpportunitiesGate record',
  siteSource: 'OpportunitiesGate page',
  relatedOpportunities: 'Related opportunities',
  inputPlaceholder: 'Ask about this opportunity...',
  askQuestion: 'Ask a question',
  askByVoice: 'Ask by voice',
  sendVoiceQuestion: 'Send voice question',
  sendQuestion: 'Send question',
  footer: 'Answers are based on the documents for this opportunity',
  askAi: 'Ask AI',
  open: (name) => `Open ${name}`,
  errorTitle: 'Something went wrong.',
  tryAgain: 'Try again',
  opening:
    "Hello. I'm here to help you make sense of this opportunity. Ask me about eligibility, deadlines, funding, or the application process and I'll point you to the relevant details.",
  voice: {
    connecting: 'Connecting to the voice assistant...',
    queued: (position) =>
      position ? `All voice sessions are busy. You are number ${position} in the queue.` : 'All voice sessions are busy. You are in the queue.',
    ready: 'Tap the microphone to ask your question.',
    recording: 'Listening... tap the microphone to send.',
    processing: 'Thinking about your question...',
    speaking: 'Assistant is speaking... tap to skip.',
    searchingWeb: 'Searching the web...',
    readingPage: 'Reading the opportunity’s page...',
    lookingUpOrganization: 'Looking up the organization...',
    skip: 'Skip spoken answer',
    end: 'End voice conversation',
  },
  talk: {
    start: 'Talk with the assistant',
    connecting: 'Connecting...',
    listening: 'Listening... just talk.',
    thinking: 'Thinking...',
    speaking: 'Speaking... talk to interrupt.',
    you: 'You',
    mute: 'Mute microphone',
    unmute: 'Unmute microphone',
    end: 'End conversation',
    tapToHear: 'Tap to hear the assistant',
  },
  contact: {
    subject: 'Subject',
    message: 'Message',
    send: 'Send',
    sending: 'Sending…',
    cancel: 'Cancel',
    cancelled: 'Not sent.',
    sent: 'Your message was sent to the OpportunitiesGate team. They will reply to your email address.',
    note: 'Sent from your account with your name and email. Nothing is sent until you press Send.',
  },
  websiteAction: {
    doIt: 'Do it',
    cancel: 'Cancel',
    cancelled: 'Not done.',
    note: 'Nothing happens on the page until you press Do it.',
    running: 'Working on the page…',
    stop: 'Stop',
    done: 'Done.',
    ops: {
      navigate: 'Open the page',
      click: 'Click',
      fill: 'Fill in',
      clear: 'Clear',
      select: 'Choose',
      check: 'Tick',
      open: 'Open',
      close: 'Close',
      next: 'Next page of',
      previous: 'Previous page of',
      go: 'Go to page',
      highlight: 'Show',
      focus: 'Go to',
      wait: 'Wait for',
      scroll: 'Scroll',
      submit: 'Send',
      compose: 'Write in the chat',
    },
    scroll: { up: 'up', down: 'down', top: 'to the top', bottom: 'to the bottom' },
    page: 'the page',
    acting: 'Working on the page…',
    failures: {
      expired: 'This action has expired. Ask me again.',
      used: 'This action was already done. Ask me again to do it once more.',
      confirm: 'This needs your confirmation first.',
      busy: 'Another action is still running on the page.',
      stopped: 'Stopped.',
      notFound: 'I couldn’t find that on the page.',
      unavailable: 'Actions on the page aren’t available right now.',
      noPage: 'The page didn’t respond.',
      generic: 'That didn’t work on the page.',
    },
  },
  errors: {
    generic: 'I couldn’t retrieve an answer right now.',
    rateLimited: 'Too many questions in a short time. Please wait a moment and try again.',
    sessionExpired: 'This assistant session has expired. Please reload the page.',
    unreachable: 'The assistant is unreachable right now.',
    MICROPHONE_DENIED: 'Microphone access was denied. Allow the microphone in your browser to talk to the assistant.',
    VOICE_UNAVAILABLE: 'The voice assistant is not available right now.',
    VOICE_BUSY: 'All voice conversations are busy right now. Try again in a few minutes, or type your question.',
    CONNECTION_CLOSED: 'The voice connection was closed.',
    QUEUE_TIMEOUT: 'No voice session became available in time. Please try again later.',
    SESSION_TIMEOUT: 'The maximum voice session duration has been reached.',
    NO_SPEECH: 'I didn’t catch that. Please try again and speak a little closer to the microphone.',
    STT_FAILED: 'I couldn’t understand the recording. Please try again.',
    EMPTY_AUDIO: 'No audio was recorded. Please try again.',
    AUDIO_TOO_LARGE: 'That recording was too long. Please ask a shorter question.',
    AI_UNAVAILABLE: 'I couldn’t retrieve an answer right now. Please try again in a moment.',
    TTS_FAILED: 'The answer is shown above, but it could not be spoken.',
    TTS_UNAVAILABLE: 'The answer is shown above; spoken answers aren’t available in this language.',
    UNAUTHORIZED: 'The voice session could not be authorized. Please try again.',
    TURN_IN_PROGRESS: 'Please wait for the current answer before asking again.',
    contactExpired: 'This draft has expired. Ask the assistant again to write a new one.',
    contactLimit: 'You have sent several messages recently. Please try again later.',
    contactNoEmail: 'Your account has no email address, so the team could not reply. Add one in your profile.',
    contactFailed: 'Your message could not be sent right now. Please try again.',
  },
}

const fr: Messages = {
  assistantName: 'Assistant de l’opportunité',
  readyToHelp: 'Prêt à vous aider',
  minimize: 'Réduire l’assistant',
  close: 'Fermer l’assistant',
  answeringAbout: 'Réponses sur',
  thisOpportunity: 'cette opportunité',
  currentOpportunity: 'Opportunité actuelle',
  exploreOpportunity: 'Explorer cette opportunité',
  suggestions: [
    'Quelle est la date limite de candidature ?',
    'Qui est éligible ?',
    'Quel est le montant du financement ?',
    'Quels documents sont requis ?',
    'Quels sont les objectifs principaux ?',
    'Comment postuler ?',
  ],
  thinking: 'Analyse de l’opportunité en cours',
  sources: 'Sources',
  webSource: 'Recherche web',
  pageSource: 'Page de l’organisateur',
  organizationSource: 'Fiche OpportunitiesGate',
  siteSource: 'Page OpportunitiesGate',
  relatedOpportunities: 'Opportunités similaires',
  inputPlaceholder: 'Posez une question sur cette opportunité...',
  askQuestion: 'Poser une question',
  askByVoice: 'Poser une question à voix haute',
  sendVoiceQuestion: 'Envoyer la question vocale',
  sendQuestion: 'Envoyer la question',
  footer: 'Les réponses s’appuient sur les documents de cette opportunité',
  askAi: 'Demander à l’IA',
  open: (name) => `Ouvrir ${name}`,
  errorTitle: 'Une erreur s’est produite.',
  tryAgain: 'Réessayer',
  opening:
    'Bonjour. Je suis là pour vous aider à comprendre cette opportunité. Posez-moi vos questions sur l’éligibilité, les dates limites, le financement ou la candidature, et je vous indiquerai les informations utiles.',
  voice: {
    connecting: 'Connexion à l’assistant vocal...',
    queued: (position) =>
      position
        ? `Toutes les sessions vocales sont occupées. Vous êtes le numéro ${position} dans la file d’attente.`
        : 'Toutes les sessions vocales sont occupées. Vous êtes dans la file d’attente.',
    ready: 'Touchez le micro pour poser votre question.',
    recording: 'Écoute en cours... touchez le micro pour envoyer.',
    processing: 'Réflexion sur votre question...',
    speaking: 'L’assistant parle... touchez pour passer.',
    searchingWeb: 'Recherche sur le web...',
    readingPage: 'Lecture de la page de l’opportunité...',
    lookingUpOrganization: 'Recherche d’informations sur l’organisation...',
    skip: 'Passer la réponse orale',
    end: 'Terminer la conversation vocale',
  },
  talk: {
    start: 'Parler avec l’assistant',
    connecting: 'Connexion...',
    listening: 'Je vous écoute... parlez simplement.',
    thinking: 'Je réfléchis...',
    speaking: 'Je parle... parlez pour m’interrompre.',
    you: 'Vous',
    mute: 'Couper le micro',
    unmute: 'Réactiver le micro',
    end: 'Terminer la conversation',
    tapToHear: 'Touchez pour entendre l’assistant',
  },
  contact: {
    subject: 'Objet',
    message: 'Message',
    send: 'Envoyer',
    sending: 'Envoi…',
    cancel: 'Annuler',
    cancelled: 'Non envoyé.',
    sent: 'Votre message a été envoyé à l’équipe OpportunitiesGate. Elle vous répondra à votre adresse e-mail.',
    note: 'Envoyé depuis votre compte avec votre nom et votre e-mail. Rien n’est envoyé avant que vous appuyiez sur Envoyer.',
  },
  websiteAction: {
    doIt: 'Faire',
    cancel: 'Annuler',
    cancelled: 'Non effectué.',
    note: 'Rien ne se passe sur la page avant que vous appuyiez sur Faire.',
    running: 'Action en cours sur la page…',
    stop: 'Arrêter',
    done: 'C’est fait.',
    ops: {
      navigate: 'Ouvrir la page',
      click: 'Cliquer sur',
      fill: 'Remplir',
      clear: 'Vider',
      select: 'Choisir',
      check: 'Cocher',
      open: 'Ouvrir',
      close: 'Fermer',
      next: 'Page suivante de',
      previous: 'Page précédente de',
      go: 'Aller à la page',
      highlight: 'Montrer',
      focus: 'Aller à',
      wait: 'Attendre',
      scroll: 'Faire défiler',
      submit: 'Envoyer',
      compose: 'Écrire dans le chat',
    },
    scroll: { up: 'vers le haut', down: 'vers le bas', top: 'tout en haut', bottom: 'tout en bas' },
    page: 'la page',
    acting: 'Action en cours sur la page…',
    failures: {
      expired: 'Cette action a expiré. Redemandez-moi.',
      used: 'Cette action a déjà été effectuée. Redemandez-moi pour la refaire.',
      confirm: 'Cette action doit d’abord être confirmée.',
      busy: 'Une autre action est encore en cours sur la page.',
      stopped: 'Arrêté.',
      notFound: 'Je n’ai pas trouvé cet élément sur la page.',
      unavailable: 'Les actions sur la page ne sont pas disponibles pour le moment.',
      noPage: 'La page n’a pas répondu.',
      generic: 'Cela n’a pas fonctionné sur la page.',
    },
  },
  errors: {
    generic: 'Je n’ai pas pu obtenir de réponse pour le moment.',
    rateLimited: 'Trop de questions en peu de temps. Patientez un instant puis réessayez.',
    sessionExpired: 'La session de l’assistant a expiré. Veuillez recharger la page.',
    unreachable: 'L’assistant est injoignable pour le moment.',
    MICROPHONE_DENIED: 'L’accès au micro a été refusé. Autorisez le micro dans votre navigateur pour parler à l’assistant.',
    VOICE_UNAVAILABLE: 'L’assistant vocal n’est pas disponible pour le moment.',
    VOICE_BUSY: 'Toutes les conversations vocales sont occupées. Réessayez dans quelques minutes, ou écrivez votre question.',
    CONNECTION_CLOSED: 'La connexion vocale a été fermée.',
    QUEUE_TIMEOUT: 'Aucune session vocale ne s’est libérée à temps. Réessayez plus tard.',
    SESSION_TIMEOUT: 'La durée maximale de la session vocale est atteinte.',
    NO_SPEECH: 'Je n’ai pas entendu. Réessayez en parlant un peu plus près du micro.',
    STT_FAILED: 'Je n’ai pas compris l’enregistrement. Veuillez réessayer.',
    EMPTY_AUDIO: 'Aucun son n’a été enregistré. Veuillez réessayer.',
    AUDIO_TOO_LARGE: 'L’enregistrement était trop long. Posez une question plus courte.',
    AI_UNAVAILABLE: 'Je n’ai pas pu obtenir de réponse. Réessayez dans un instant.',
    TTS_FAILED: 'La réponse est affichée ci-dessus, mais elle n’a pas pu être lue à voix haute.',
    TTS_UNAVAILABLE: 'La réponse est affichée ci-dessus ; la lecture à voix haute n’est pas disponible dans cette langue.',
    UNAUTHORIZED: 'La session vocale n’a pas pu être autorisée. Veuillez réessayer.',
    TURN_IN_PROGRESS: 'Attendez la fin de la réponse en cours avant de poser une autre question.',
    contactExpired: 'Ce brouillon a expiré. Demandez à nouveau à l’assistant d’en rédiger un.',
    contactLimit: 'Vous avez envoyé plusieurs messages récemment. Réessayez plus tard.',
    contactNoEmail: 'Votre compte n’a pas d’adresse e-mail, l’équipe ne pourrait pas vous répondre. Ajoutez-en une dans votre profil.',
    contactFailed: 'Votre message n’a pas pu être envoyé pour le moment. Réessayez.',
  },
}

const ar: Messages = {
  assistantName: 'مساعد الفرصة',
  readyToHelp: 'جاهز للمساعدة',
  minimize: 'تصغير المساعد',
  close: 'إغلاق المساعد',
  answeringAbout: 'إجابات حول',
  thisOpportunity: 'هذه الفرصة',
  currentOpportunity: 'الفرصة الحالية',
  exploreOpportunity: 'استكشف هذه الفرصة',
  suggestions: [
    'ما هو الموعد النهائي للتقديم؟',
    'من يحق له التقديم؟',
    'ما هو مبلغ التمويل المتاح؟',
    'ما هي الوثائق المطلوبة؟',
    'ما هي الأهداف الرئيسية؟',
    'كيف أقدم طلبي؟',
  ],
  thinking: 'جارٍ تحليل الفرصة',
  sources: 'المصادر',
  webSource: 'بحث على الويب',
  pageSource: 'صفحة الجهة المنظمة',
  organizationSource: 'سجل OpportunitiesGate',
  siteSource: 'صفحة OpportunitiesGate',
  relatedOpportunities: 'فرص مشابهة',
  inputPlaceholder: 'اسأل عن هذه الفرصة...',
  askQuestion: 'اطرح سؤالًا',
  askByVoice: 'اسأل بالصوت',
  sendVoiceQuestion: 'إرسال السؤال الصوتي',
  sendQuestion: 'إرسال السؤال',
  footer: 'تستند الإجابات إلى وثائق هذه الفرصة',
  askAi: 'اسأل الذكاء الاصطناعي',
  open: (name) => `فتح ${name}`,
  errorTitle: 'حدث خطأ ما.',
  tryAgain: 'إعادة المحاولة',
  opening:
    'مرحبًا. أنا هنا لمساعدتك على فهم هذه الفرصة. اسألني عن شروط الأهلية أو المواعيد النهائية أو التمويل أو طريقة التقديم، وسأرشدك إلى المعلومات المناسبة.',
  voice: {
    connecting: 'جارٍ الاتصال بالمساعد الصوتي...',
    queued: (position) =>
      position ? `جميع الجلسات الصوتية مشغولة. ترتيبك في قائمة الانتظار: ${position}.` : 'جميع الجلسات الصوتية مشغولة. أنت في قائمة الانتظار.',
    ready: 'اضغط على الميكروفون لطرح سؤالك.',
    recording: 'جارٍ الاستماع... اضغط على الميكروفون للإرسال.',
    processing: 'جارٍ التفكير في سؤالك...',
    speaking: 'المساعد يتحدث... اضغط للتخطي.',
    searchingWeb: 'جارٍ البحث على الويب...',
    readingPage: 'جارٍ قراءة صفحة الفرصة...',
    lookingUpOrganization: 'جارٍ البحث عن الجهة المنظمة...',
    skip: 'تخطي الإجابة الصوتية',
    end: 'إنهاء المحادثة الصوتية',
  },
  talk: {
    start: 'تحدّث مع المساعد',
    connecting: 'جارٍ الاتصال...',
    listening: 'أنا أستمع... تحدّث فقط.',
    thinking: 'أفكّر...',
    speaking: 'أتحدّث... تكلّم لمقاطعتي.',
    you: 'أنت',
    mute: 'كتم الميكروفون',
    unmute: 'تشغيل الميكروفون',
    end: 'إنهاء المحادثة',
    tapToHear: 'اضغط لسماع المساعد',
  },
  contact: {
    subject: 'الموضوع',
    message: 'الرسالة',
    send: 'إرسال',
    sending: 'جارٍ الإرسال…',
    cancel: 'إلغاء',
    cancelled: 'لم تُرسل.',
    sent: 'أُرسلت رسالتك إلى فريق OpportunitiesGate. سيرد الفريق على بريدك الإلكتروني.',
    note: 'تُرسل من حسابك باسمك وبريدك الإلكتروني. لن يُرسل شيء قبل أن تضغط على إرسال.',
  },
  websiteAction: {
    doIt: 'تنفيذ',
    cancel: 'إلغاء',
    cancelled: 'لم يتم التنفيذ.',
    note: 'لن يحدث شيء على الصفحة قبل أن تضغط على تنفيذ.',
    running: 'جارٍ التنفيذ على الصفحة…',
    stop: 'إيقاف',
    done: 'تم.',
    ops: {
      navigate: 'فتح الصفحة',
      click: 'الضغط على',
      fill: 'ملء',
      clear: 'مسح',
      select: 'اختيار',
      check: 'تحديد',
      open: 'فتح',
      close: 'إغلاق',
      next: 'الصفحة التالية من',
      previous: 'الصفحة السابقة من',
      go: 'الانتقال إلى الصفحة',
      highlight: 'إظهار',
      focus: 'الانتقال إلى',
      wait: 'انتظار',
      scroll: 'تمرير',
      submit: 'إرسال',
      compose: 'الكتابة في المحادثة',
    },
    scroll: { up: 'للأعلى', down: 'للأسفل', top: 'إلى الأعلى تماماً', bottom: 'إلى الأسفل تماماً' },
    page: 'الصفحة',
    acting: 'جارٍ التنفيذ على الصفحة…',
    failures: {
      expired: 'انتهت صلاحية هذا الإجراء. اطلب مني مرة أخرى.',
      used: 'تم تنفيذ هذا الإجراء من قبل. اطلب مني مرة أخرى لإعادته.',
      confirm: 'يحتاج هذا الإجراء إلى تأكيدك أولاً.',
      busy: 'هناك إجراء آخر قيد التنفيذ على الصفحة.',
      stopped: 'تم الإيقاف.',
      notFound: 'لم أجد ذلك على الصفحة.',
      unavailable: 'الإجراءات على الصفحة غير متاحة حالياً.',
      noPage: 'لم تستجب الصفحة.',
      generic: 'لم ينجح ذلك على الصفحة.',
    },
  },
  errors: {
    generic: 'تعذر الحصول على إجابة الآن.',
    rateLimited: 'أسئلة كثيرة في وقت قصير. يرجى الانتظار قليلًا ثم المحاولة مجددًا.',
    sessionExpired: 'انتهت صلاحية جلسة المساعد. يرجى إعادة تحميل الصفحة.',
    unreachable: 'يتعذر الوصول إلى المساعد الآن.',
    MICROPHONE_DENIED: 'تم رفض الوصول إلى الميكروفون. اسمح باستخدام الميكروفون في متصفحك للتحدث مع المساعد.',
    VOICE_UNAVAILABLE: 'المساعد الصوتي غير متاح الآن.',
    VOICE_BUSY: 'كل المحادثات الصوتية مشغولة الآن. حاول مرة أخرى بعد بضع دقائق، أو اكتب سؤالك.',
    CONNECTION_CLOSED: 'تم إغلاق الاتصال الصوتي.',
    QUEUE_TIMEOUT: 'لم تتوفر جلسة صوتية في الوقت المحدد. يرجى المحاولة لاحقًا.',
    SESSION_TIMEOUT: 'تم بلوغ الحد الأقصى لمدة الجلسة الصوتية.',
    NO_SPEECH: 'لم أسمعك جيدًا. حاول مرة أخرى وتحدث بالقرب من الميكروفون.',
    STT_FAILED: 'لم أتمكن من فهم التسجيل. يرجى المحاولة مجددًا.',
    EMPTY_AUDIO: 'لم يتم تسجيل أي صوت. يرجى المحاولة مجددًا.',
    AUDIO_TOO_LARGE: 'التسجيل طويل جدًا. يرجى طرح سؤال أقصر.',
    AI_UNAVAILABLE: 'تعذر الحصول على إجابة الآن. يرجى المحاولة بعد قليل.',
    TTS_FAILED: 'الإجابة معروضة أعلاه، لكن تعذر نطقها.',
    TTS_UNAVAILABLE: 'الإجابة معروضة أعلاه؛ الإجابات الصوتية غير متاحة بهذه اللغة.',
    UNAUTHORIZED: 'تعذر التحقق من الجلسة الصوتية. يرجى المحاولة مجددًا.',
    TURN_IN_PROGRESS: 'يرجى انتظار انتهاء الإجابة الحالية قبل طرح سؤال جديد.',
    contactExpired: 'انتهت صلاحية هذه المسودة. اطلب من المساعد كتابة مسودة جديدة.',
    contactLimit: 'لقد أرسلت عدة رسائل مؤخرا. يرجى المحاولة لاحقا.',
    contactNoEmail: 'لا يحتوي حسابك على بريد إلكتروني، لذلك لا يمكن للفريق الرد عليك. أضف بريدا في ملفك الشخصي.',
    contactFailed: 'تعذر إرسال رسالتك الآن. يرجى المحاولة مرة أخرى.',
  },
}

export const MESSAGES: Record<Locale, Messages> = { en, fr, ar }

// Texts of the site-wide assistant (about OpportunitiesGate: what it is, contact, terms, privacy),
// the opportunity texts it replaces, per language.
const SITE_TEXTS: Record<Locale, Partial<Messages>> = {
  en: {
    assistantName: 'OpportunitiesGate Assistant',
    thisOpportunity: 'OpportunitiesGate',
    currentOpportunity: 'Topic',
    exploreOpportunity: 'Ask about OpportunitiesGate',
    suggestions: [
      'What is OpportunitiesGate?',
      'How can I contact the team?',
      'Do you sell my data?',
      'Do plans renew automatically?',
    ],
    thinking: 'Checking our pages',
    inputPlaceholder: 'Ask about OpportunitiesGate, contact, privacy...',
    footer: 'Answers are based on OpportunitiesGate’s own pages, not legal advice',
    opening:
      'Hello. I can answer your questions about OpportunitiesGate: what we offer, how to contact the team, and our terms and privacy policy. What would you like to know?',
  },
  fr: {
    assistantName: 'Assistant OpportunitiesGate',
    thisOpportunity: 'OpportunitiesGate',
    currentOpportunity: 'Sujet',
    exploreOpportunity: 'Questions sur OpportunitiesGate',
    suggestions: [
      'Qu’est-ce qu’OpportunitiesGate ?',
      'Comment contacter l’équipe ?',
      'Vendez-vous mes données ?',
      'Les abonnements se renouvellent-ils automatiquement ?',
    ],
    thinking: 'Consultation de nos pages',
    inputPlaceholder: 'Posez une question sur OpportunitiesGate, le contact, la confidentialité...',
    footer: 'Réponses fondées sur les pages d’OpportunitiesGate, pas un conseil juridique',
    opening:
      'Bonjour. Je peux répondre à vos questions sur OpportunitiesGate : ce que nous proposons, comment contacter l’équipe, nos conditions et notre politique de confidentialité. Que souhaitez-vous savoir ?',
  },
  ar: {
    assistantName: 'مساعد OpportunitiesGate',
    thisOpportunity: 'OpportunitiesGate',
    currentOpportunity: 'الموضوع',
    exploreOpportunity: 'اسأل عن OpportunitiesGate',
    suggestions: [
      'ما هي OpportunitiesGate؟',
      'كيف يمكنني التواصل مع الفريق؟',
      'هل تبيعون بياناتي؟',
      'هل تتجدد الباقات تلقائيا؟',
    ],
    thinking: 'جارٍ مراجعة صفحاتنا',
    inputPlaceholder: 'اسأل عن OpportunitiesGate أو التواصل أو الخصوصية...',
    footer: 'الإجابات مبنية على صفحات OpportunitiesGate وليست استشارة قانونية',
    opening:
      'مرحبا. يمكنني الإجابة عن أسئلتك حول OpportunitiesGate: ما نقدمه، وكيفية التواصل مع الفريق، وشروطنا وسياسة الخصوصية. ماذا تريد أن تعرف؟',
  },
}

/** The interface texts, with a site assistant's own texts when it is not the opportunity assistant. */
export function messagesFor(locale: Locale, siteAssistant?: 'site'): Messages {
  return siteAssistant === 'site' ? { ...MESSAGES[locale], ...SITE_TEXTS[locale] } : MESSAGES[locale]
}
