import type { Language } from "./config";

export type PrivacySection = { title: string; text?: string[]; items?: string[] };
export type PrivacyPolicy = { edition: string; sections: PrivacySection[] };

const ru: PrivacyPolicy = {
  edition: "Редакция от 12 декабря 2026 года",
  sections: [
    {
      title: "Коротко",
      text: [
        "Приложение показывает то, что ваша клиника уже хранит в МИС MyDoc, и передаёт в неё записи на приём. Берём только данные, без которых это не работает. Не продаём их и не показываем рекламу.",
      ],
    },
    {
      title: "Кто отвечает за данные",
      text: [
        "Медицинскую карту ведёт клиника в своей МИС MyDoc, она оператор ваших медицинских данных. Шлюз приложения хранит только то, чего в МИС нет: учётные записи, протоколы осмотров и журнал доступа.",
        "Ключ доступа клиники к МИС лежит только на шлюзе. В приложении его нет, поэтому из телефона нельзя добраться до чужих карт.",
      ],
    },
    {
      title: "Что хранит шлюз",
      items: [
        "Логин (телефон пациента или почта врача) и пароль в виде хеша argon2. Сам пароль не хранится.",
        "Сессии входа: только хеш токена, срок 30 дней. При выходе сессия удаляется.",
        "Протоколы осмотров, пока API МИС не принимает их. Когда метод появится, шлюз сам отправит накопленные протоколы в МИС.",
        "При записи без аккаунта: ФИО, дата рождения, пол, телефон и ИИН. Они нужны клинике, чтобы завести карточку.",
        "Ответы «Приду» и «Не смогу», лист ожидания свободного времени.",
        "Журнал доступа: кто из врачей и когда открывал карту и сохранял протокол. Запись журнала нельзя изменить или удалить, это запрещено на уровне базы. Вы видите свой журнал в разделе «Осмотры».",
      ],
    },
    {
      title: "Что остаётся на телефоне",
      items: [
        "Сессия входа, настройки языка и темы, напоминания о визитах. Напоминания показывает сам телефон, через сервер они не идут.",
        "Код для входа, если вы его включили: только хеш, в Keychain на iPhone или под ключом Android Keystore. Он никуда не отправляется. Лицо и отпечаток проверяет сам телефон, приложение узнаёт только ответ «да» или «нет».",
        "При выходе из аккаунта сессия, код и напоминания стираются.",
      ],
      text: ["Местоположение, контакты, фото и рекламные идентификаторы приложение не запрашивает."],
    },
    {
      title: "Кому передаём",
      text: [
        "Только клинике, в которой вы лечитесь: запись, перенос и отмену приёма. Больше никому. Государственным органам только в случаях, прямо названных в законе.",
      ],
    },
    {
      title: "Где хранятся данные",
      text: [
        "На хакатоне шлюз работает на сервере во Франкфурте и хранит данные тестовых клиник. Закон Казахстана требует держать базы с персональными данными граждан внутри страны, поэтому перед запуском в настоящей клинике шлюз переезжает на сервер в Казахстане. Это один контейнер и один файл базы.",
      ],
    },
    {
      title: "Ваши права",
      text: [
        "Вы можете узнать, какие данные о вас есть, исправить их, отозвать согласие или попросить удалить. Медицинскую карту исправляет клиника: закон обязывает её хранить записи определённый срок. Обратитесь в регистратуру клиники.",
      ],
    },
    {
      title: "Законы",
      text: [
        "Закон Республики Казахстан от 21 мая 2013 года № 94-V «О персональных данных и их защите» и правила врачебной тайны из Кодекса «О здоровье народа и системе здравоохранения».",
      ],
    },
  ],
};

const kz: PrivacyPolicy = {
  edition: "2026 жылғы 12 желтоқсандағы редакция",
  sections: [
    {
      title: "Қысқаша",
      text: [
        "Қолданба клиникаңыз MyDoc МАЖ-да сақтайтын деректерді көрсетеді және қабылдауға жазылуды соған жібереді. Тек жұмысқа қажет деректерді аламыз. Оларды сатпаймыз және жарнама көрсетпейміз.",
      ],
    },
    {
      title: "Деректерге кім жауап береді",
      text: [
        "Медициналық картаны клиника өзінің MyDoc МАЖ-ында жүргізеді, медициналық деректеріңіздің операторы сол. Қолданба шлюзі МАЖ-да жоқ нәрсені ғана сақтайды: есептік жазбаларды, қарау хаттамаларын және кіру журналын.",
        "Клиниканың МАЖ-ға кіру кілті тек шлюзде. Қолданбада ол жоқ, сондықтан телефоннан бөтен карталарға жету мүмкін емес.",
      ],
    },
    {
      title: "Шлюз не сақтайды",
      items: [
        "Логин (пациенттің телефоны немесе дәрігердің поштасы) және argon2 хеші түріндегі құпиясөз. Құпиясөздің өзі сақталмайды.",
        "Кіру сессиялары: тек токен хеші, мерзімі 30 күн. Шыққанда сессия жойылады.",
        "МАЖ API хаттамаларды қабылдамайынша, қарау хаттамалары. Әдіс пайда болғанда шлюз жиналғандарын МАЖ-ға өзі жібереді.",
        "Аккаунтсыз жазылғанда: аты-жөні, туған күні, жынысы, телефоны және ЖСН. Олар клиникаға карточка ашу үшін қажет.",
        "«Барамын» және «Бара алмаймын» жауаптары, бос уақытты күту тізімі.",
        "Кіру журналы: қай дәрігер картаны қашан ашқаны және хаттаманы сақтағаны. Журнал жазбасын өзгертуге немесе жоюға болмайды, бұған дерекқор деңгейінде тыйым салынған. Өз журналыңызды «Қараулар» бөлімінен көресіз.",
      ],
    },
    {
      title: "Телефонда не қалады",
      items: [
        "Кіру сессиясы, тіл мен тақырып баптаулары, қабылдау туралы еске салулар. Еске салуларды телефонның өзі көрсетеді, олар сервер арқылы өтпейді.",
        "Кіру коды, егер қосқан болсаңыз: тек хеш, iPhone-да Keychain ішінде немесе Android Keystore кілтімен. Ол ешқайда жіберілмейді. Бет пен саусақ ізін телефонның өзі тексереді, қолданба тек «иә» немесе «жоқ» жауабын біледі.",
        "Аккаунттан шыққанда сессия, код және еске салулар өшіріледі.",
      ],
      text: ["Қолданба орналасқан жерді, контактілерді, фотоларды және жарнамалық идентификаторларды сұрамайды."],
    },
    {
      title: "Кімге береміз",
      text: [
        "Тек емделетін клиникаңызға: қабылдауға жазылу, ауыстыру және бас тарту. Басқа ешкімге. Мемлекеттік органдарға тек заңда тікелей аталған жағдайларда.",
      ],
    },
    {
      title: "Деректер қайда сақталады",
      text: [
        "Хакатонда шлюз Франкфурттағы серверде жұмыс істейді және тест клиникаларының деректерін сақтайды. Қазақстан заңы азаматтардың дербес деректері бар базаларды ел ішінде сақтауды талап етеді, сондықтан нақты клиникада іске қосар алдында шлюз Қазақстандағы серверге көшеді. Бұл бір контейнер және бір дерекқор файлы.",
      ],
    },
    {
      title: "Сіздің құқықтарыңыз",
      text: [
        "Сіз туралы қандай деректер бар екенін біле аласыз, оларды түзете аласыз, келісімді қайтарып ала аласыз немесе жоюды сұрай аласыз. Медициналық картаны клиника түзетеді: заң оны жазбаларды белгілі мерзім сақтауға міндеттейді. Клиника тіркеу орнына хабарласыңыз.",
      ],
    },
    {
      title: "Заңдар",
      text: [
        "Қазақстан Республикасының 2013 жылғы 21 мамырдағы № 94-V «Дербес деректер және оларды қорғау туралы» Заңы және «Халық денсаулығы және денсаулық сақтау жүйесі туралы» Кодекстегі дәрігерлік құпия ережелері.",
      ],
    },
  ],
};

const en: PrivacyPolicy = {
  edition: "Version of December 12, 2026",
  sections: [
    {
      title: "In short",
      text: [
        "The app shows what your clinic already keeps in the MyDoc MIS and sends your appointments to it. We take only the data needed for that. We do not sell it and show no ads.",
      ],
    },
    {
      title: "Who is responsible",
      text: [
        "Your clinic keeps your medical record in its MyDoc MIS and is the operator of your medical data. The app gateway stores only what the MIS lacks: accounts, visit protocols and the access log.",
        "The clinic's MIS access key lives only on the gateway. The app does not contain it, so a phone cannot reach other people's records.",
      ],
    },
    {
      title: "What the gateway stores",
      items: [
        "Your login (patient phone or doctor email) and an argon2 hash of your password. The password itself is not stored.",
        "Sign-in sessions: only a token hash, valid for 30 days. Signing out deletes the session.",
        "Visit protocols, until the MIS API accepts them. Once the method exists, the gateway sends the stored protocols to the MIS by itself.",
        "When booking without an account: full name, date of birth, sex, phone and IIN. The clinic needs them to open a record.",
        '"I\'ll come" and "I can\'t" answers and the waitlist for free slots.',
        'Access log: which doctor opened your record or saved a protocol, and when. Log entries cannot be changed or deleted, the database forbids it. You can see your log under "Visits".',
      ],
    },
    {
      title: "What stays on your phone",
      items: [
        "Your session, language and theme settings, visit reminders. Reminders are shown by the phone itself and never go through the server.",
        'The passcode, if you turned it on: only a hash, in the iPhone Keychain or under an Android Keystore key. It is never sent anywhere. Your face and fingerprint are checked by the phone, the app only learns "yes" or "no".',
        "Signing out erases the session, the passcode and reminders.",
      ],
      text: ["The app does not ask for location, contacts, photos or advertising identifiers."],
    },
    {
      title: "Who we share with",
      text: [
        "Only the clinic where you are treated: booking, moving and cancelling visits. Nobody else. Government bodies only in cases named directly in the law.",
      ],
    },
    {
      title: "Where data is kept",
      text: [
        "During the hackathon the gateway runs on a server in Frankfurt with test clinic data. Kazakhstan law requires databases with citizens' personal data to be kept inside the country, so before launch in a real clinic the gateway moves to a server in Kazakhstan. It is one container and one database file.",
      ],
    },
    {
      title: "Your rights",
      text: [
        "You can learn what data we have about you, correct it, withdraw consent or ask to delete it. The clinic corrects the medical record: the law requires it to keep records for a set period. Contact the clinic front desk.",
      ],
    },
    {
      title: "Laws",
      text: [
        'Law of the Republic of Kazakhstan No. 94-V of May 21, 2013 "On Personal Data and Their Protection" and the medical confidentiality rules of the Code "On Public Health and the Healthcare System".',
      ],
    },
  ],
};

const policies: Record<Language, PrivacyPolicy> = { ru, kz, en };

export function privacyPolicy(language: string): PrivacyPolicy {
  return policies[language as Language] ?? ru;
}
