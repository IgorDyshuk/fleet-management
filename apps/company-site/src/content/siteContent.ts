export interface NavigationItem {
  label: string;
  href: `#${string}`;
}

export interface ServiceItem {
  number: string;
  title: string;
  description: string;
}

export interface FleetItem {
  category: string;
  title: string;
  description: string;
  capacity: string;
  tone: 'bronze' | 'forest' | 'stone';
}

export interface SiteContent {
  brand: {
    eyebrow: string;
    name: string;
  };
  navigation: NavigationItem[];
  hero: {
    kicker: string;
    title: string;
    description: string;
    phoneLabel: string;
  };
  about: {
    eyebrow: string;
    title: string;
    paragraphs: string[];
    values: Array<{ number: string; label: string }>;
  };
  services: {
    eyebrow: string;
    title: string;
    description: string;
    items: ServiceItem[];
  };
  fleet: {
    eyebrow: string;
    title: string;
    description: string;
    items: FleetItem[];
  };
  contacts: {
    eyebrow: string;
    title: string;
    description: string;
    phone: string;
    phoneHref: `tel:${string}`;
    email: string;
    emailHref: `mailto:${string}`;
    region: string;
    schedule: string;
  };
}

export const siteContent: SiteContent = {
  brand: {
    eyebrow: 'Ритуальна служба',
    name: 'Назва компанії',
  },
  navigation: [
    { label: 'Про компанію', href: '#about' },
    { label: 'Послуги', href: '#services' },
    { label: 'Автопарк', href: '#fleet' },
    { label: 'Контакти', href: '#contacts' },
  ],
  hero: {
    kicker: 'Поруч, коли це особливо важливо',
    title: 'Гідна турбота у складний момент',
    description:
      'Допомагаємо родині пройти організаційні кроки спокійно, уважно та з повагою до кожної деталі.',
    phoneLabel: 'Зателефонувати',
  },
  about: {
    eyebrow: 'Про компанію',
    title: 'Уважність до людей. Відповідальність у кожній деталі.',
    paragraphs: [
      'Ми створили службу, у якій родина отримує зрозумілу підтримку та спокій у вирішенні організаційних питань.',
      'Працюємо делікатно, дотримуємося домовленостей і допомагаємо організувати необхідне без зайвого навантаження для близьких.',
    ],
    values: [
      { number: '24/7', label: 'Приймаємо звернення' },
      { number: '01', label: 'Один дзвінок — початок допомоги' },
      { number: '100%', label: 'Увага до деталей' },
    ],
  },
  services: {
    eyebrow: 'Послуги',
    title: 'Допомога, зібрана в одному місці',
    description:
      'Нижче наведено демонстраційний перелік. Остаточні назви та склад послуг узгодимо з компанією перед публікацією.',
    items: [
      {
        number: '01',
        title: 'Організація церемонії',
        description:
          'Координація основних етапів, часу, місця та всіх залучених служб.',
      },
      {
        number: '02',
        title: 'Спеціалізовані перевезення',
        description:
          'Делікатна організація транспорту відповідно до маршруту та формату церемонії.',
      },
      {
        number: '03',
        title: 'Церемоніальний супровід',
        description:
          'Допомога координатора в день прощання та контроль погодженого плану.',
      },
      {
        number: '04',
        title: 'Консультація та документи',
        description:
          'Зрозуміле пояснення послідовності дій і допомога з організаційними питаннями.',
      },
    ],
  },
  fleet: {
    eyebrow: 'Наш автопарк',
    title: 'Транспорт для різних форматів церемонії',
    description:
      'У макеті використані нейтральні фотозаглушки. Перед запуском тут будуть реальні фотографії та характеристики автомобілів компанії.',
    items: [
      {
        category: 'Церемоніальний транспорт',
        title: 'Преміальний катафалк',
        description: 'Стриманий автомобіль для церемоніального перевезення.',
        capacity: 'Демонстраційна картка',
        tone: 'bronze',
      },
      {
        category: 'Супровід',
        title: 'Мікроавтобус',
        description: 'Комфортний транспорт для супроводу родини та близьких.',
        capacity: 'Демонстраційна картка',
        tone: 'forest',
      },
      {
        category: 'Спеціалізований транспорт',
        title: 'Резервний автомобіль',
        description: 'Додатковий борт для організації складних маршрутів.',
        capacity: 'Демонстраційна картка',
        tone: 'stone',
      },
      {
        category: 'Церемоніальний транспорт',
        title: 'Класичний катафалк',
        description: 'Стриманий автомобіль для традиційного формату церемонії.',
        capacity: 'Демонстраційна картка',
        tone: 'forest',
      },
      {
        category: 'Супровід',
        title: 'Автомобіль супроводу',
        description: 'Транспорт для координатора та супроводу церемонії.',
        capacity: 'Демонстраційна картка',
        tone: 'bronze',
      },
      {
        category: 'Для родини',
        title: 'Пасажирський мінівен',
        description: 'Комфортний автомобіль для перевезення близьких.',
        capacity: 'Демонстраційна картка',
        tone: 'stone',
      },
      {
        category: 'Технічний транспорт',
        title: 'Допоміжний автомобіль',
        description: 'Автомобіль для додаткових організаційних завдань.',
        capacity: 'Демонстраційна картка',
        tone: 'forest',
      },
    ],
  },
  contacts: {
    eyebrow: 'Контакти',
    title: 'Ми готові спокійно відповісти на ваші запитання',
    description:
      'Зателефонуйте — координатор уточнить ситуацію, пояснить наступні кроки та допоможе з організацією.',
    phone: '+38 (000) 000 00 00',
    phoneHref: 'tel:+380000000000',
    email: 'info@company.com.ua',
    emailHref: 'mailto:info@company.com.ua',
    region: 'Дніпро',
    schedule: 'Щодня, цілодобово',
  },
};
