import type { QuestionItem, UserAnswer } from '../types/domain';

export const QUESTIONS: QuestionItem[] = [
  {
    id: 'q_iliski_amaci',
    code: '01',
    category: 'iliski_beklenti',
    categoryLabel: 'İlişki Hedefi & Beklenti',
    prompt: "BuDevir'de nasıl bir tanışma ve ilişki arıyorsun?",
    helperText: 'Beklentini baştan netleştirerek aynı niyetteki kişilerle eşleşmeni sağlıyoruz.',
    allowCustomOther: true,
    allowPreferNotToSay: true,
    options: [
      {
        id: 'am_evlilik',
        label: 'Evliliğe açık, ciddi ve uzun vadeli bir ilişki',
        groupTag: 'ciddi',
      },
      {
        id: 'am_ciddi',
        label: 'Önce güven ve uyum; sağlam bir uzun vadeli ilişki',
        groupTag: 'ciddi',
      },
      {
        id: 'am_zamana_yay',
        label: 'Acele etmeden, zamanla tanıyarak ilerlemek istiyorum',
        groupTag: 'dengeli',
      },
      {
        id: 'am_arkadaslik',
        label: 'Önce kafa dengi güçlü bir arkadaşlık ve sohbet arıyorum',
        groupTag: 'rahat',
      },
    ],
    followUps: [
      {
        triggerOptionIds: ['*'],
        id: 'f_aile_cocuk',
        title: 'Gelecekte evlilik ve çocuk fikrine nasıl bakıyorsun?',
        subtitle: 'Uzun vadeli planlarda uyum yakalamamız için sana en yakın seçeneği işaretle.',
        mode: 'single_select',
        allowCustomOther: true,
        allowPreferNotToSay: true,
        options: [
          { id: 'aile_istiyorum', label: 'Aile kurmak ve çocuk sahibi olmak istiyorum' },
          { id: 'aile_ileride', label: 'Doğru kişiyle ileride düşünebilirim' },
          { id: 'aile_cocuk_yok', label: 'Evlilik olabilir ama çocuk düşünmüyorum' },
          { id: 'aile_net_degil', label: 'Henüz net bir planım yok, akışına bırakıyorum' },
        ],
      },
    ],
  },
  {
    id: 'q_haftasonu_enerji',
    code: '02',
    category: 'sosyal_ritim',
    categoryLabel: 'Sosyal Enerji & Hafta Sonu',
    prompt: 'Hafta sonları ve boş zamanlarda en çok nasıl bir ritim seni mutlu eder?',
    helperText: 'Birlikte vakit geçirme tarzı ilişkideki günlük uyumu belirleyen en büyük etkenlerden biridir.',
    allowCustomOther: true,
    allowPreferNotToSay: true,
    options: [
      {
        id: 'hs_sakin',
        label: 'Evde sakinlik, film/dizi veya baş başa yürüyüş',
        groupTag: 'sakin',
      },
      {
        id: 'hs_kafe',
        label: 'Yeni kafeler, güzel restoranlar ve şehir gezisi',
        groupTag: 'dengeli',
      },
      {
        id: 'hs_doga',
        label: 'Şehirden kaçamak, doğa, kamp veya sahil rotaları',
        groupTag: 'dengeli',
      },
      {
        id: 'hs_etkinlik',
        label: 'Konser, tiyatro, sergi veya maç atmosferi',
        groupTag: 'sosyal',
      },
      {
        id: 'hs_aile_dost',
        label: 'Aile ve yakın dostlarla kalabalık sofralar',
        groupTag: 'sakin',
      },
    ],
    followUps: [
      {
        triggerOptionIds: ['*'],
        id: 'f_sosyal_tempo',
        title: 'Hafta içi iş veya okul sonrası sosyal tempon nasıldır?',
        mode: 'single_select',
        allowCustomOther: false,
        allowPreferNotToSay: true,
        options: [
          { id: 'tempo_evcil', label: 'Genellikle evde dinlenmeyi ve sakin akşamları severim' },
          { id: 'tempo_esnek', label: 'Haftada 1–2 kez dışarı çıkar, gerisinde dinlenirim' },
          { id: 'tempo_hareketli', label: 'Akşamları da dışarıda, sporda veya etkinliklerde olmayı severim' },
        ],
      },
    ],
  },
  {
    id: 'q_iletisim_tarzi',
    code: '03',
    category: 'iletisim_uyum',
    categoryLabel: 'İletişim & Anlaşma Tarzı',
    prompt: 'İlişkide iletişim ve ufak anlaşmazlık anlarında tarzın nasıldır?',
    helperText: 'Aynı dili konuşmak, sorunları büyümeden çözmenin en kolay yoludur.',
    allowCustomOther: true,
    allowPreferNotToSay: true,
    options: [
      {
        id: 'il_acik_aninda',
        label: 'Açık sözlüyüm; bekletmeden konuşup hemen çözerim',
        groupTag: 'acik_iletisim',
      },
      {
        id: 'il_sakinlesip',
        label: 'Önce biraz sakinleşir, sonra kırıcı olmadan konuşurum',
        groupTag: 'sakin_iletisim',
      },
      {
        id: 'il_mizah',
        label: 'Gerginliği mizah ve tatlı dille yumuşatarak çözerim',
        groupTag: 'sakin_iletisim',
      },
      {
        id: 'il_mesafeli',
        label: 'Bir süre kendi içime kapanır, sessiz kalmayı tercih ederim',
        groupTag: 'mesafeli',
      },
    ],
    followUps: [
      {
        triggerOptionIds: ['*'],
        id: 'f_mesajlasma_sikligi',
        title: 'Gün içinde iletişim ve haberleşme beklentin nasıldır?',
        mode: 'single_select',
        allowCustomOther: false,
        allowPreferNotToSay: true,
        options: [
          { id: 'msg_sik', label: 'Gün içinde sık sık yazışmayı ve aramayı severim' },
          { id: 'msg_dengeli', label: 'Gün içi ufak haberleşmeler, akşam uzun sohbet ideal' },
          { id: 'msg_yuz_yuze', label: 'Mesajlaşmadan çok yüz yüze vakit geçirmeyi önemserim' },
        ],
      },
    ],
  },
  {
    id: 'q_aliskanliklar',
    code: '04',
    category: 'aliskanlik_ortam',
    categoryLabel: 'Alışkanlıklar & Sosyal Ortam',
    prompt: 'Alkol kullanımı ve akşam/eğlence ortamları konusundaki yaşam tarzın nasıl?',
    helperText: 'Alt kısımdan sigara durumunu seçebilir, istersen karşı tarafta kesinlikle istemediğin alışkanlıkları belirtebilirsin.',
    allowCustomOther: true,
    allowPreferNotToSay: true,
    options: [
      {
        id: 'alk_kesin_yok',
        label: 'Alkol kullanmam, sakin ve alkolsüz ortamları tercih ederim',
        groupTag: 'geleneksel',
      },
      {
        id: 'alk_icmem_esnek',
        label: 'Ben içmem ama sosyal bir yemekte bulunmak beni rahatsız etmez',
        groupTag: 'dengeli',
      },
      {
        id: 'alk_sosyal',
        label: 'Özel günlerde ve yemeklerde ölçülü sosyal içiciyim',
        groupTag: 'sekuler',
      },
      {
        id: 'alk_gece_hayati',
        label: 'Sosyal içiciyim; gece hayatı, pub ve konser ortamlarını severim',
        groupTag: 'ozgur',
      },
    ],
    followUps: [
      {
        triggerOptionIds: ['*'],
        id: 'f_sigara_durumu',
        title: 'Sigara veya elektronik sigara kullanıyor musun?',
        mode: 'single_select',
        allowCustomOther: false,
        allowPreferNotToSay: true,
        options: [
          { id: 'sigara_hayir', label: 'Hayır, kullanmıyorum' },
          { id: 'sigara_ara_sira', label: 'Nadiren / sadece sosyal ortamda' },
          { id: 'alis_sigara', label: 'Evet, düzenli kullanıyorum' },
        ],
      },
      {
        triggerOptionIds: ['*'],
        id: 'red_aliskanliklar',
        title: 'Karşı tarafta hangi alışkanlık varsa kesinlikle birlikte olmazsın?',
        subtitle:
          'Zorunlu değildir. Seçim yapmadan da devam edebilir, "Kısıtlamam yok" diyebilir veya kırmızı seçtiklerini karşılıklı olarak gizleyebilirsin.',
        mode: 'red_exclusion_multi',
        allowPreferNotToSay: true,
        options: [
          { id: 'alis_sigara', label: 'Düzenli sigara veya elektronik sigara kullanması' },
          { id: 'alk_sosyal', label: 'Alkol kullanması (sosyal içici veya gece hayatı)' },
          { id: 'alk_gece_hayati', label: 'Gece kulübü / bar ortamlarına sık gitmesi' },
          { id: 'alk_kesin_yok', label: 'Sosyal / içkili ortamlara hiç girmemesi' },
        ],
      },
    ],
  },
  {
    id: 'q_kariyer_paylasim',
    code: '05',
    category: 'kariyer_duzen',
    categoryLabel: 'Çalışma Hayatı & Ortak Düzen',
    prompt: 'Çalışma hayatı ve ilişkide maddi paylaşım konusunda yaklaşımın nedir?',
    helperText: 'Ortak bir hayat kurarken maddi beklentilerde anlaşmak büyük huzur sağlar.',
    allowCustomOther: true,
    allowPreferNotToSay: true,
    options: [
      {
        id: 'mad_ortak',
        label: 'İki taraf da üretmeli, hayatı ve masrafları ortak paylaşmalı',
        groupTag: 'dengeli',
      },
      {
        id: 'mad_esnek',
        label: 'Katı kuralım yok; birbirine destek olarak dengeli paylaşılmalı',
        groupTag: 'dengeli',
      },
      {
        id: 'mad_centilmen',
        label: 'Geleneksel centilmenlik; ana maddi sorumluluk erkekte olmalı',
        groupTag: 'geleneksel',
      },
      {
        id: 'mad_herkes_kendi',
        label: 'Herkes kendi bütçesini bağımsız yönetmeli',
        groupTag: 'ozgur',
      },
    ],
    followUps: [
      {
        triggerOptionIds: ['*'],
        id: 'f_sehir_yasam',
        title: 'İleride nasıl bir şehir ve yaşam düzeni hayal ediyorsun?',
        mode: 'single_select',
        allowCustomOther: true,
        allowPreferNotToSay: true,
        options: [
          { id: 'seh_buyuksehir', label: 'Büyük şehir temposu, kariyer ve canlı sosyal hayat' },
          { id: 'seh_sakin', label: 'Daha sakin bir sahil kasabası veya huzurlu şehir' },
          { id: 'seh_yurtdisi', label: 'Yurt dışı veya yeni bir şehre taşınmaya açığım' },
          { id: 'seh_mevcut', label: 'Yaşadığım şehirde ve sevdiklerime yakın kalmak isterim' },
        ],
      },
    ],
  },
  {
    id: 'q_hobi_kultur',
    code: '06',
    category: 'sosyal_ritim',
    categoryLabel: 'Hobiler, Spor & Kültür',
    prompt: 'Seni en çok heyecanlandıran aktivite, spor veya hobi alanı hangisi?',
    helperText: 'Ortak keyifler ilk buluşmanın ve uzun sohbetlerin en doğal başlangıcıdır.',
    allowCustomOther: true,
    allowPreferNotToSay: true,
    options: [
      { id: 'hobi_fitness', label: 'Fitness, pilates, koşu veya yüzme' },
      { id: 'hobi_takim_spor', label: 'Futbol, basketbol, tenis veya maç izlemek' },
      { id: 'hobi_seyahat', label: 'Seyahat etmek ve yeni şehirler/koylar keşfetmek' },
      { id: 'hobi_sanat', label: 'Sinema, kitap, tiyatro veya sergi' },
      { id: 'hobi_doga', label: 'Doğa yürüyüşü, kamp veya deniz' },
      { id: 'hobi_mutfak', label: 'Kahve kültürü, yemek yapmak ve yeni mekanlar' },
      { id: 'hobi_teknoloji', label: 'Oyun, teknoloji, müzik veya tasarım' },
      { id: 'hobi_sakin', label: 'Belirli bir hobiden çok keyifli sohbet ve dinlenme' },
    ],
    followUps: [
      {
        triggerOptionIds: ['*'],
        id: 'f_evcil_hayvan',
        title: 'Evcil hayvanlarla aran nasıl?',
        mode: 'single_select',
        allowCustomOther: false,
        allowPreferNotToSay: true,
        options: [
          { id: 'pet_var', label: 'Evcil hayvanım var / evde mutlaka isterim' },
          { id: 'pet_severim', label: 'Çok severim, birlikte bakabiliriz' },
          { id: 'pet_uzaktan', label: 'Uzaktan severim, evde beslemek bana göre değil' },
          { id: 'pet_alerji', label: 'Alerjim var veya evcil hayvan düşünmüyorum' },
        ],
      },
    ],
  },
  {
    id: 'q_iliski_sinirlari',
    code: '07',
    category: 'iletisim_uyum',
    categoryLabel: 'Güven & İlişki Sınırları',
    prompt: 'İlişkide kıskançlık, özel alan ve sosyal medya sınırın nedir?',
    helperText: 'Sınırlarını baştan paylaşmak, yanlış anlaşılmaları önler.',
    allowCustomOther: true,
    allowPreferNotToSay: true,
    options: [
      {
        id: 'sin_dengeli',
        label: 'Dengeli güven; şeffaf, saygılı ve açık sınırlar',
        groupTag: 'dengeli',
      },
      {
        id: 'sin_sahiplenici',
        label: 'Sahiplenici ve ilgiliyim, karşılıklı özen beklerim',
        groupTag: 'dengeli',
      },
      {
        id: 'sin_ozgur',
        label: 'Özgürlükçüyüm; özel alana ve arkadaş çevresine karışmam',
        groupTag: 'ozgur',
      },
      {
        id: 'sin_kati',
        label: 'Korumacı ve net sınırlarım vardır; yakın çevrede mesafe isterim',
        groupTag: 'geleneksel',
      },
    ],
    followUps: [
      {
        triggerOptionIds: ['*'],
        id: 'red_iliski_davranislari',
        title: 'Bir ilişkide hangi yaklaşım veya beklentiyle kesinlikle birlikte olmazsın?',
        subtitle:
          'Zorunlu değildir. Seçim yapmadan da devam edebilir, "Kısıtlamam yok" diyebilir veya kırmızı kutucuklarla sınırlarını belirleyebilirsin.',
        mode: 'red_exclusion_multi',
        allowPreferNotToSay: true,
        options: [
          { id: 'sin_kati', label: 'Aşırı kıskançlık ve özel alana katı kısıtlama' },
          { id: 'sin_ozgur', label: 'Özel alan ve karşı cins sınırlarının tamamen serbest olması' },
          { id: 'am_arkadaslik', label: 'Ciddi ilişki yerine yalnızca arkadaşlık / sohbet araması' },
          { id: 'aile_cocuk_yok', label: 'Gelecekte kesinlikle çocuk düşünmemesi' },
          { id: 'pet_var', label: 'Evde evcil hayvan beslemesi (alerji veya düzen nedeniyle)' },
        ],
      },
    ],
  },
  {
    id: 'q_giyim_estetik',
    code: '08',
    category: 'aliskanlik_ortam',
    categoryLabel: 'Stil & Dış Görünüş',
    prompt: 'Kendi giyim tarzını ve dış görünüş çizgini nasıl tanımlarsın?',
    helperText: 'Kendi stilini seçtikten sonra karşı taraftaki yaklaşımını belirtebilirsin.',
    allowCustomOther: true,
    allowPreferNotToSay: true,
    options: [
      { id: 'giy_spor_rahat', label: 'Günlük, spor ve rahat (Casual)', groupTag: 'dengeli' },
      { id: 'giy_klasik_sik', label: 'Klasik, özenli ve şık (Smart Casual)', groupTag: 'dengeli' },
      { id: 'giy_modern_ozgur', label: 'Modern, özgür ve trend odaklı', groupTag: 'ozgur' },
      { id: 'giy_sade_olculu', label: 'Sade, ölçülü ve zarif', groupTag: 'geleneksel' },
      { id: 'giy_tesettur', label: 'Tesettürlü / muhafazakâr stil', groupTag: 'muhafazakar' },
    ],
    followUps: [
      {
        triggerOptionIds: ['*'],
        id: 'f_karsi_giyim_beklentisi',
        title: 'Partnerinin giyim tarzı konusunda yaklaşımın nedir?',
        mode: 'single_select',
        allowCustomOther: true,
        allowPreferNotToSay: true,
        options: [
          { id: 'kb_karismam', label: 'Kimsenin kıyafetine karışmam, kendi tarzı önemli' },
          { id: 'kb_dengeli', label: 'Ortama göre özenli ve bakımlı olması hoşuma gider' },
          { id: 'kb_olculu', label: 'Sade ve ölçülü bir tarzı tercih ederim' },
          { id: 'kb_tesettur', label: 'Tesettürlü / muhafazakâr giyim benim için önemli' },
        ],
      },
    ],
  },
  {
    id: 'q_yasam_dunya',
    code: '09',
    category: 'yasam_dunya',
    categoryLabel: 'Yaşam Tarzı & Dünya Görüşü',
    prompt: 'Hayata bakışını ve yaşam tarzını en iyi hangi çizgi anlatır?',
    helperText:
      'Son soruda genel yaşam çizgini seçebilir; dilersen altta kesinlikle anlaşamayacağını düşündüğün yaşam tarzını işaretleyebilirsin.',
    allowCustomOther: true,
    allowPreferNotToSay: true,
    options: [
      { id: 'yas_sekuler', label: 'Seküler & modern yaşam tarzı', groupTag: 'sekuler' },
      {
        id: 'yas_dengeli',
        label: 'Dengeli; hem modern hem geleneklere saygılı',
        groupTag: 'dengeli',
      },
      {
        id: 'yas_geleneksel',
        label: 'Geleneksel & aile değerleri odaklı',
        groupTag: 'geleneksel',
      },
      {
        id: 'yas_muhafazakar',
        label: 'Muhafazakâr & maneviyat odaklı',
        groupTag: 'muhafazakar',
      },
      {
        id: 'yas_kriter_degil',
        label: 'Kişinin kendi tercihi, benim için belirleyici değil',
        groupTag: 'dengeli',
      },
    ],
    followUps: [
      {
        triggerOptionIds: ['*'],
        id: 'f_dunya_gorusu',
        title: 'Gündem ve dünya görüşü bir ilişkide senin için ne kadar önemli?',
        mode: 'single_select',
        allowCustomOther: false,
        allowPreferNotToSay: true,
        options: [
          {
            id: 'dg_ayni_cizgi',
            label: 'Temel değerlerde ve hayata bakışta aynı çizgide olmamız önemli',
          },
          {
            id: 'dg_saygi_yeter',
            label: 'Farklı fikirler olabilir; karşılıklı saygı ve nezaket yeterli',
          },
          {
            id: 'dg_gundem_uzak',
            label: 'Gündem ve tartışmalardan uzak, daha sakin bir hayat severim',
          },
          {
            id: 'dg_farketmez',
            label: 'Benim için belirleyici bir kriter değil',
          },
        ],
      },
      {
        triggerOptionIds: ['*'],
        id: 'red_yasam_cizgisi',
        title: 'Hangi yaşam tarzı çizgisiyle kesinlikle birlikte olmazsın?',
        subtitle:
          'Zorunlu değildir. Seçim yapmadan da devam edebilir, "Kısıtlamam yok" diyebilir veya kırmızı seçtiklerini karşılıklı olarak gizleyebilirsin.',
        mode: 'red_exclusion_multi',
        allowPreferNotToSay: true,
        options: [
          { id: 'yas_muhafazakar', label: 'Muhafazakâr / maneviyat merkezli yaşam tarzı' },
          { id: 'yas_geleneksel', label: 'Geleneksel / aile merkezli kurallı yaşam tarzı' },
          { id: 'yas_sekuler', label: 'Tamamen seküler / modern yaşam tarzı' },
          { id: 'dg_ayni_cizgi', label: 'Dünya görüşünde birebir aynı çizgide olmayı şart koşması' },
        ],
      },
    ],
  },
];

export const CATEGORY_LABELS: Record<string, string> = {
  iliski_beklenti: 'İlişki Hedefi & Gelecek',
  sosyal_ritim: 'Sosyal Enerji & Hobiler',
  iletisim_uyum: 'İletişim & İlişki Sınırları',
  aliskanlik_ortam: 'Alışkanlıklar & Stil',
  kariyer_duzen: 'Kariyer & Yaşam Düzeni',
  yasam_dunya: 'Yaşam Tarzı & Dünya Görüşü',
};

export const TOPIC_DISCLOSURE_LABELS: Record<string, string> = {
  q_iliski_amaci: 'İlişki Hedefi & Beklenti',
  f_aile_cocuk: 'Evlilik & Çocuk Planı',
  q_haftasonu_enerji: 'Hafta Sonu & Yaşam Ritmi',
  f_sosyal_tempo: 'Hafta İçi Sosyal Tempo',
  q_iletisim_tarzi: 'İletişim & Anlaşma Tarzı',
  f_mesajlasma_sikligi: 'Günlük Haberleşme Beklentisi',
  q_aliskanliklar: 'Alkol & Sosyal Ortam Tercihi',
  f_sigara_durumu: 'Sigara Kullanım Durumu',
  red_aliskanliklar: 'Alışkanlık Kırmızı Çizgisi',
  q_kariyer_paylasim: 'Çalışma Hayatı & Maddi Paylaşım',
  f_sehir_yasam: 'Şehir & Yaşam Düzeni Planı',
  q_hobi_kultur: 'Hobiler, Spor & Kültür',
  f_evcil_hayvan: 'Evcil Hayvan Yaklaşımı',
  q_iliski_sinirlari: 'Güven & İlişki Sınırları',
  red_iliski_davranislari: 'İlişki Sınırı Kırmızı Çizgisi',
  q_giyim_estetik: 'Kendi Giyim Tarzı',
  f_karsi_giyim_beklentisi: 'Partner Giyim Yaklaşımı',
  q_yasam_dunya: 'Yaşam Tarzı & Dünya Görüşü',
  f_dunya_gorusu: 'Gündem & Dünya Görüşü Önceliği',
  red_yasam_cizgisi: 'Yaşam Tarzı Kırmızı Çizgisi',
};

export function formatPreferNotToSayLabel(topicId: string): string {
  return TOPIC_DISCLOSURE_LABELS[topicId] || topicId;
}

export function isSingleQuestionValid(
  question: QuestionItem,
  answer?: UserAnswer
): boolean {
  if (!answer || !answer.selectedOptionId) return false;
  if (
    answer.selectedOptionId === 'other_custom' &&
    !answer.customOtherText?.trim()
  ) {
    return false;
  }

  const activeFollowUps = question.followUps.filter((f) => {
    if (!answer.selectedOptionId) return false;
    if (answer.selectedOptionId === 'prefer_not_to_say') {
      return f.mode === 'red_exclusion_multi';
    }
    return (
      f.triggerOptionIds.includes('*') ||
      f.triggerOptionIds.includes(answer.selectedOptionId)
    );
  });

  for (const f of activeFollowUps) {
    if (f.mode === 'single_select') {
      const subSelected = answer.followUpSingleAnswers[f.id];
      if (!subSelected) return false;
      if (
        subSelected === 'other_custom' &&
        !answer.followUpCustomTexts[f.id]?.trim()
      ) {
        return false;
      }
    }
  }

  return true;
}
