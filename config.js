/*
 * Café details for the website — the ONE place to edit them (M51).
 * تفاصيل الكافيه للموقع — هنا بس تعدّلها.
 *
 * - Keep the quotes; save the file as UTF-8.
 * - An empty value ('') hides that line or button on the site.
 * - After any change here, run the export again (website/README.md): it
 *   copies the name, tagline, address, phone, hours and baseUrl into the
 *   <head> of index.html and menu.html (page title, Google, WhatsApp link
 *   previews — they don't run this file). Then upload config.js,
 *   index.html and menu.html.
 *   بعد أي تعديل هنا شغّل أمر التصدير مرة ثانية حتى ينكتب الاسم والعنوان
 *   والدوام بعناوين الصفحات ومعاينة الروابط، وارفع الملفات الثلاثة.
 * - baseUrl is also what the table QR codes open: after changing it, print
 *   website/qr/print.html again.
 */
window.KHOTAR_CONFIG = {
  // الاسم بالعربي وبالإنگليزي
  nameAr: 'خطار',
  nameEn: 'Khotar Cafe',

  // سطر قصير: يطلع جوة الاسم بالفوتر، وبعنوان الصفحة ووصفها بـ Google
  tagline: 'شاي عراقي، قهوة، عصائر، وأركيلة كما تحب',

  // العنوان (بدون مدينة لحد ما تتأكد)
  address: 'شارع أربعين، مقابل مبنى الزراعة، فوق كببجي',

  // الهاتف مثل ما ينكتب للناس، وللاتصال (أرقام بس مع +964)
  phoneDisplay: '+964 772 524 2443',
  phoneTel: '+9647725242443',

  // واتساب: رابط wa.me بالرقم الدولي بدون + (فارغ = يختفي الزر)
  whatsapp: 'https://wa.me/9647725242443',

  // انستغرام: اسم الحساب بدون @ (فارغ = يختفي)
  instagram: '',

  // رابط الخريطة (Google Maps → مشاركة → نسخ الرابط). فارغ = يختفي زر «افتح الخريطة»
  mapUrl: '',

  // الدوام — يتعدّل: النص اللي ينعرض، ووقت الفتح والسد (24 ساعة، توقيت بغداد)
  // إذا وقت السد أصغر من وقت الفتح يعني يسد بعد نص الليل.
  hours: {
    text: 'يومياً من 4 عصراً إلى 2 بعد منتصف الليل',
    open: '16:00',
    close: '02:00',
  },

  // مميزات المكان بقسم «الأجواء» — فارغة لحد ما تتأكد منها (القسم يطلع بدونها).
  // شيل // من أول السطر للميزة الصحيحة بس، وعدّل كلامها إذا تريد:
  features: [
    // { title: 'منطقة تدخين', text: 'مكان مخصص للأركيلة بتهوية جيدة، فلا تصل الرائحة إلى بقية المقهى.', tone: 'copper' },
    // { title: 'قسم عائلي', text: 'جلسة هادئة ومستقلة للعائلات، بعيداً عن الازدحام.', tone: 'mint' },
    // { title: 'مباريات على الشاشة', text: 'كل المباريات الكبيرة على شاشة عريضة وبصوت واضح.', tone: 'saffron' },
  ],

  // عنوان الموقع بعد الرفع (https://…) — تستعمله أكواد الطاولات ومعاينة الروابط
  // (صورة WhatsApp / Facebook لازم رابط كامل). فارغ لحد ما ينحجز الدومين.
  // TODO(owner): set after hosting is chosen, then run the export.
  baseUrl: '',
};
