import { request, getSession, escapeHtml as esc } from './api.js';
import { openDialog, showMessage } from './site.js';

const $ = selector => document.querySelector(selector);
const money = value => new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', maximumFractionDigits: 0 }).format(value);
const bookingLink = (kind, id) => `/member.html?kind=${encodeURIComponent(kind)}&item=${encodeURIComponent(id)}`;
let catalog;

function courseCard(course, guide = false) {
  return `<article class="card"><img class="card-image" src="${esc(course.image)}" alt="${esc(course.title)}" loading="lazy" width="512" height="352"><div class="card-body"><span class="card-category">${guide ? 'OKUMA REHBERİ' : 'EĞİTİM'}</span><h3>${esc(course.title)}</h3><p>${esc(course.description)}</p><button type="button" class="button secondary" data-detail-kind="course" data-detail-id="${esc(course.id)}">${guide ? 'Rehberi oku' : 'Eğitimi incele'}</button></div></article>`;
}

function planCard(plan, index) {
  return `<article class="plan-card${index === 1 ? ' featured' : ''}"><span class="eyebrow">${index === 1 ? 'DÜZENLİ ANTRENMAN' : 'AYLIK ÜYELİK'}</span><h3>${esc(plan.title)}</h3><p>${esc(plan.description)}</p><div class="plan-price">${money(plan.price)} <span>/ ay</span></div><ul class="feature-list">${plan.details.map(detail => `<li>${esc(detail)}</li>`).join('')}</ul><a class="button${index === 1 ? '' : ' secondary'}" href="/member.html?plan=${esc(plan.id)}">Planı seç</a></article>`;
}

function showDetail(kind, id) {
  const collection = catalog[{ trainer: 'trainers', course: 'courses', workshop: 'workshops' }[kind]];
  const item = collection?.find(item => item.id === id);
  if (!item) return;
  openDialog({ title: item.title, body: `<img src="${esc(item.image)}" alt="${esc(item.title)}"><p>${esc(item.description)}</p>${kind === 'trainer' ? `<p><strong>${esc(item.specialty)}</strong> · ${money(item.price)} / saat</p>` : ''}<ul>${item.details.map(detail => `<li>${esc(detail)}</li>`).join('')}</ul>${item.schedule ? `<p>${esc(item.schedule)}</p>` : ''}<a class="button" href="${bookingLink(kind, item.id)}">${kind === 'trainer' ? 'Seans için başvur' : 'Eğitime başvur'}</a><p class="disclosure">Başvurular üye panelinden takip edilir. Bu adımda ödeme alınmaz.</p>` });
}

const cafeMenu = [
  { id:'shake', title:'Protein shake', image:'Gemini_Generated_Image_hflw0ohflw0ohflw.png', description:'Antrenman sonrası kısa bir mola için meyveli karışımlar.', details:['Whey veya bitkisel protein seçeneğini kafeterya ekibine sorabilirsin.', 'Meyve ve süt seçenekleri günlük menüye göre değişebilir.'] },
  { id:'meal', title:'Hafif öğünler', image:'Gemini_Generated_Image_gwupaigwupaigwup.png', description:'Gün içinde keyifle tercih edebileceğin tabaklar.', details:['Günün tabaklarını ve porsiyon seçeneklerini salonda inceleyebilirsin.', 'İçerikler ve hazırlama seçenekleri için kafeterya ekibinden bilgi al.'] },
  { id:'coffee', title:'Kahveler', image:'Gemini_Generated_Image_181bip181bip181b.png', description:'Espresso, latte ve daha fazlası; mola senin.', details:['Sıcak veya soğuk kahve seçeneklerini sorabilirsin.', 'Süt tercihini sipariş sırasında belirtebilirsin.'] },
  { id:'smoothie', title:'Smoothie’ler', image:'Gemini_Generated_Image_zeithtzeithtzeit.png', description:'Taze meyve seçenekleriyle renkli bir mola.', details:['Mevsime göre değişen meyve karışımları sunulur.', 'İlave şeker ve süt seçeneklerini sipariş sırasında öğrenebilirsin.'] },
  { id:'dessert', title:'Tatlı molası', image:'Gemini_Generated_Image_456qmq456qmq456q.png', description:'Küçük bir tatlı molası için seçenekleri keşfet.', details:['Günün tatlıları için kafeterya ekibine danış.', 'Porsiyon ve içerik bilgileri salonda paylaşılır.'] },
  { id:'bar', title:'İçecek barı', image:'Gemini_Generated_Image_1eqjjv1eqjjv1eqj.png', description:'Meyveli içecekler ve ferahlatıcı alternatifler.', details:['Günün içeceklerini salondaki menüden inceleyebilirsin.', 'İçerik tercihlerini sipariş sırasında paylaşabilirsin.'] }
];
const gallery = [
  ['Gemini_Generated_Image_hc0vz8hc0vz8hc0v.png','Kafeterya oturma alanı'],
  ['Gemini_Generated_Image_culpi8culpi8culp.png','Mola ve dinlenme alanı'],
  ['Gemini_Generated_Image_qdctr1qdctr1qdct.png','Kafeteryadan bir görünüm']
];

function renderCafe() {
  $('#cafe-menu').innerHTML = cafeMenu.map(item => `<article class="card"><img class="card-image" src="/medya/${esc(item.image)}" alt="${esc(item.title)}" loading="lazy" width="512" height="352"><div class="card-body"><h3>${esc(item.title)}</h3><p>${esc(item.description)}</p><button class="button secondary" type="button" data-menu-item="${item.id}">İçeriği incele</button></div></article>`).join('');
  $('#cafe-gallery').innerHTML = gallery.map(([image,title], index) => `<button type="button" data-gallery="${index}" aria-label="${esc(title)} fotoğrafını büyüt"><img src="/medya/${esc(image)}" alt="${esc(title)}" loading="lazy" width="512" height="384"><span>${esc(title)}</span></button>`).join('');
}

async function renderContact() {
  const settings = await request('/api/settings');
  const item = (title, content) => `<div class="contact-item"><h3>${title}</h3>${content}</div>`;
  $('#contact-info').innerHTML = [
    item('Bizi bul', settings.address ? `<p>${esc(settings.address)}</p><a class="text-link" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(settings.address)}" target="_blank" rel="noopener noreferrer">Haritada aç</a>` : '<p>Adres bilgisi henüz eklenmedi.</p>'),
    item('Telefon', settings.phone ? `<a class="text-link" href="tel:${esc(settings.phone.replace(/[^+\d]/g,''))}">${esc(settings.phone)}</a>` : '<p>Telefon bilgisi henüz eklenmedi. Formdan bize ulaşabilirsin.</p>'),
    item('E-posta', settings.email ? `<a class="text-link" href="mailto:${encodeURIComponent(settings.email)}">${esc(settings.email)}</a>` : '<p>E-posta bilgisi henüz eklenmedi. Formdan bize ulaşabilirsin.</p>'),
    item('Çalışma saatleri', `<p>${esc(settings.hours || 'Saat bilgisi henüz eklenmedi.')}</p>`)
  ].join('');
  $('#social-links').innerHTML = ['instagram','linkedin','github'].filter(key => settings[key]?.startsWith('https://')).map(key => `<a href="${esc(settings[key])}" target="_blank" rel="noopener noreferrer">${{ instagram:'Instagram',linkedin:'LinkedIn',github:'GitHub' }[key]}</a>`).join('');
  const form = $('#contact-form');
  const { user } = await getSession();
  if (user) { form.elements.namedItem('name').value = user.name; form.elements.namedItem('email').value = user.email; }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const button = form.querySelector('[type=submit]');
    if (button.disabled) return;
    button.disabled = true;
    try {
      await request('/api/contact', { method:'POST', body:Object.fromEntries(new FormData(form)) });
      showMessage($('#contact-message'), 'Mesajın salon yönetiminin gelen kutusuna kaydedildi. Teşekkürler!');
      form.elements.namedItem('subject').value = ''; form.elements.namedItem('message').value = '';
    } catch (error) { showMessage($('#contact-message'), error.message, true); }
    finally { button.disabled = false; }
  });
}

async function init() {
  const page = document.body.dataset.page;
  if (page === 'cafe') return renderCafe();
  if (page === 'contact') return renderContact();
  catalog = await request('/api/catalog');
  if (page === 'home') {
    $('#home-courses').innerHTML = catalog.courses.slice(0,3).map(item => courseCard(item)).join('');
    $('#home-plans').innerHTML = catalog.plans.map(planCard).join('');
  } else if (page === 'education') {
    $('#course-cards').innerHTML = catalog.courses.slice(0,3).map(item => courseCard(item)).join('');
    $('#guide-cards').innerHTML = catalog.courses.slice(3).map(item => courseCard(item,true)).join('');
    $('#workshop-cards').innerHTML = catalog.workshops.map(item => `<article class="workshop-card"><span class="eyebrow">ATÖLYE</span><h3>${esc(item.title)}</h3><p>${esc(item.description)}</p><p class="schedule">${esc(item.schedule)}</p><div class="workshop-actions"><button type="button" class="button secondary" data-detail-kind="workshop" data-detail-id="${esc(item.id)}">Detayları gör</button><a class="button" href="${bookingLink('workshop',item.id)}">Başvuru yap</a></div></article>`).join('');
  } else if (page === 'trainers') {
    $('#trainer-cards').innerHTML = catalog.trainers.map(item => `<article class="card trainer-card"><img class="card-image" src="${esc(item.image)}" alt="${esc(item.title)}" loading="lazy" width="512" height="576"><div class="card-body"><span class="card-category">${esc(item.specialty)}</span><h3>${esc(item.title)}</h3><p>${esc(item.description)}</p><div class="trainer-meta"><strong>${money(item.price)}</strong><span>/ bireysel seans, saat</span></div><button type="button" class="button secondary" data-detail-kind="trainer" data-detail-id="${esc(item.id)}">Profilini görüntüle</button></div></article>`).join('');
  }
}

document.addEventListener('click', event => {
  const detail = event.target.closest('[data-detail-kind]');
  if (detail && catalog) showDetail(detail.dataset.detailKind, detail.dataset.detailId);
  const menu = event.target.closest('[data-menu-item]');
  if (menu) {
    const item = cafeMenu.find(item => item.id === menu.dataset.menuItem);
    if (item) openDialog({ title:item.title, body:`<img src="/medya/${esc(item.image)}" alt="${esc(item.title)}"><p>${esc(item.description)}</p><ul>${item.details.map(detail => `<li>${esc(detail)}</li>`).join('')}</ul><p class="disclosure">İçerik ve alerjen bilgilerini sipariş öncesinde salondaki ekibe danış. Bu sayfadan sipariş veya ödeme alınmaz.</p><a class="button" href="/iletişim.html">Sorunu bize ilet</a>` });
  }
  const photo = event.target.closest('[data-gallery]');
  if (photo && gallery[Number(photo.dataset.gallery)]) {
    const [image,title] = gallery[Number(photo.dataset.gallery)];
    openDialog({ title,body:`<img src="/medya/${esc(image)}" alt="${esc(title)}" class="gallery-enlarged">` });
  }
});

init().catch(error => {
  const area = document.querySelector('.loading');
  if (area) showMessage(area,error.message,true);
  else { const notice = document.createElement('div'); document.querySelector('main').prepend(notice); showMessage(notice,error.message,true); }
});
