/**
 * CAPFIT — Secciones Informativas por Defecto para Cada Tienda
 */

const { defaultPrincipal } = require('./plans');
const { getStoreById } = require('./tenant-resolver');

function getDefaultSectionsForStore(store) {
  const storeName = (store && store.name) || 'Nuestra Tienda';
  const about = (store && store.about) || {};
  const email = about.email || (store && store.ownerEmail) || `contacto@${(store && store.subdomain) || 'tienda'}.capfit.shop`;
  const phone = about.phone || '+54 9 11 5555-0199';
  const location = about.location || 'Buenos Aires, Argentina';
  const brandName = about.brandName || storeName;

  return {
    home: {
      heroTitle: (store && store.heroTitle) || 'Probátela.\nComprá con confianza.',
      heroSubtitle: (store && store.tagline) || 'Usá IA para verte con tus gorras favoritas antes de comprarlas.',
      heroBadge: '🔥 PROBADOR CON IA EN VIVO',
      heroCtaPrimary: 'PROBAR AHORA →',
      heroCtaSecondary: 'Ver catálogo',
      heroProofCount: '+3.500 personas ya probaron',
      heroRatingText: '★★★★★ 4.9 (327 opiniones)',
      announcementActive: true,
      announcementText1: 'Envío gratis en compras mayores a $39.999',
      announcementText2: '30 días para cambios y devoluciones',
      announcementText3: '¿Necesitás ayuda? Escribinos por WhatsApp',
      trust1Title: 'Probá en 3 pasos',
      trust1Desc: 'Elegí, subí tu foto y mirá el resultado.',
      trust2Title: 'Envíos a todo el país',
      trust2Desc: 'Envío gratis en compras mayores a $39.999.',
      trust3Title: '30 días para cambios',
      trust3Desc: 'Si no te convence, lo cambiás sin problema.',
      trust4Title: 'Compra 100% segura',
      trust4Desc: 'Tus datos están protegidos siempre.',
      catalogHeadline: 'Gorras más vendidas',
      catalogSubtitle: 'Elegí tu modelo favorito y probalo con nuestro probador virtual con Inteligencia Artificial'
    },
    about: {
      brandName: brandName,
      tagline: about.tagline || (store && store.tagline) || 'Probadores virtuales de gorras y accesorios con IA.',
      story: about.story || `En ${storeName} fusionamos diseño de autor, materiales de máxima calidad y tecnología de probador virtual con Inteligencia Artificial.`,
      mission: about.mission || 'Brindar a cada cliente la seguridad de elegir el producto perfecto antes de comprar con probador interactivo.',
      vision: about.vision || 'Ser la marca referente en diseño de accesorios y moda urbana con probadores virtuales.',
      quality: about.quality || 'Selección rigurosa de tejidos, costuras reforzadas de alta durabilidad y herrajes anatómicos.',
      foundedYear: about.foundedYear || '2024',
      location: location,
      email: email,
      phone: phone,
      statsHappyClients: about.statsHappyClients || '+2.500',
      statsTryonAccuracy: about.statsTryonAccuracy || '99.2%',
      statsFastShipping: about.statsFastShipping || '24-48 hs'
    },
    faq: {
      subtitle: 'Encontrá respuestas rápidas sobre el probador con IA, envíos, medios de pago y garantías.',
      items: [
        {
          id: 'faq-1',
          cat: 'ia',
          q: '¿Cómo funciona el probador virtual con Inteligencia Artificial?',
          a: `En ${storeName} utilizamos visión computacional para calibrar el tamaño, ángulo e iluminación de la prenda en tu rostro. Podés subir una foto o usar tu cámara en vivo y probarte cualquier modelo al instante.`
        },
        {
          id: 'faq-2',
          cat: 'ia',
          q: '¿Mis fotos quedan guardadas o son privadas?',
          a: 'Tu privacidad es absoluta. Tu foto se procesa de forma efímera en la memoria de la sesión y se destruye inmediatamente después.'
        },
        {
          id: 'faq-3',
          cat: 'envios',
          q: '¿Cuánto tarda en llegar mi pedido y cuánto cuesta el envío?',
          a: 'Para CABA y Gran Buenos Aires las entregas se realizan entre 24 y 48 horas hábiles. Para el resto del país, entre 3 y 5 días hábiles.'
        },
        {
          id: 'faq-4',
          cat: 'pagos',
          q: '¿Cuáles son los medios de pago aceptados?',
          a: 'Aceptamos tarjetas de crédito, débito y dinero en cuenta a través de Mercado Pago.'
        },
        {
          id: 'faq-5',
          cat: 'garantia',
          q: '¿Qué hago si el producto no me queda como esperaba?',
          a: 'Contás con 30 días corridos desde que recibís tu pedido para solicitar cambio o devolución.'
        }
      ]
    },
    envios: {
      freeShippingThreshold: 40000,
      freeShippingBanner: '¡Envío Gratis disponible! En compras superiores a $40.000 a cualquier punto del país.',
      standardTitle: 'Envío Estándar Nacional',
      standardTime: '3 a 5 días hábiles',
      standardCarrier: 'Andreani / Correo Argentino con seguimiento en tiempo real directo a tu puerta o sucursal.',
      expressTitle: 'Express CABA y GBA',
      expressTime: '24 a 48 hs hábiles',
      expressDesc: 'Servicio de mensajería prioritario para compras realizadas de Lunes a Viernes antes de las 13:00 hs.',
      pickupTitle: 'Retiro en Sucursal / Showroom',
      pickupTime: 'Gratis / Inmediato',
      pickupAddress: location,
      packagingTitle: 'Embalaje Protector Reforzado',
      packagingDesc: 'Despachamos cada pedido en cajas rígidas con soporte anatómico interno.'
    },
    cambios: {
      daysGuarantee: 30,
      bannerTitle: '30 Días Corridos de Garantía Sin Preguntas',
      bannerDesc: 'Tenés hasta 30 días posteriores a la fecha de recepción para solicitar un cambio de producto.',
      step1Title: 'Contactanos',
      step1Desc: `Escribinos por WhatsApp al ${phone} o a ${email}.`,
      step2Title: 'Despachá el Paquete',
      step2Desc: 'Te enviamos una etiqueta prepaga para que dejes el paquete en la sucursal más cercana.',
      step3Title: 'Recibí o Reintegrá',
      step3Desc: 'Una vez verificado el paquete, despachamos el nuevo modelo o te reintegramos el monto.',
      cond1: 'El producto debe estar nuevo, sin uso, sin perfumes ni marcas.',
      cond2: 'Conservar la etiqueta original colocada y el empaque rígido.',
      cond3: 'Presentar el número de orden o comprobante de compra digital.',
      whatsappNumber: phone
    },
    contacto: {
      whatsapp: phone,
      whatsappDesc: 'Respuesta rápida (menos de 15 min)',
      email: email,
      emailDesc: 'Para consultas generales, pedidos especiales o soporte de compra',
      hoursTitle: 'Horarios de Atención',
      hoursDesc: 'Lunes a Sábados de 9:00 a 20:00 hs',
      locationTitle: 'Punto de Entrega & Showroom',
      locationDesc: location,
      headerTitle: 'Contactanos',
      headerSubtitle: 'Estamos disponibles para resolver tus dudas sobre el catálogo y el probador con IA.'
    },
    terminos: {
      lastUpdated: 'Enero 2026',
      art1Title: '1. Aceptación de los Términos',
      art1Body: `Al acceder a ${storeName}, el usuario acepta los presentes Términos y Condiciones.`,
      art2Title: '2. Uso del Probador Virtual con IA',
      art2Body: 'El probador virtual es una herramienta orientativa basada en modelos de Inteligencia Artificial para estimar el calce visual de accesorios.',
      art3Title: '3. Precios y Moneda',
      art3Body: 'Todos los precios publicados en el catálogo están expresados en pesos argentinos (ARS).',
      art4Title: '4. Jurisdicción y Ley Aplicable',
      art4Body: 'Los presentes Términos y Condiciones se rigen por las leyes de la República Argentina.'
    },
    privacidad: {
      art1Title: '1. Privacidad en el Probador Virtual',
      art1Body: 'Las imágenes se procesan de forma efímera en la memoria volátil de la sesión y no se almacenan permanentemente.',
      art2Title: '2. Seguridad de Pagos',
      art2Body: 'Las transacciones se procesan de forma cifrada a través de pasarelas de pago certificadas.',
      art3Title: '3. Derechos del Titular',
      art3Body: `Conforme a la Ley N° 25.326, podés solicitar la actualización o eliminación de tus datos escribiendo a ${email}.`
    }
  };
}

function getStoreSections(storeId) {
  const store = getStoreById(storeId) || getStoreById('principal') || { ...defaultPrincipal };
  const defaults = getDefaultSectionsForStore(store);
  const saved = store.sections || {};

  return {
    home: { ...defaults.home, ...(saved.home || {}) },
    about: { ...defaults.about, ...(store.about || {}), ...(saved.about || {}) },
    faq: { ...defaults.faq, ...(saved.faq || {}) },
    envios: { ...defaults.envios, ...(saved.envios || {}) },
    cambios: { ...defaults.cambios, ...(saved.cambios || {}) },
    contacto: { ...defaults.contacto, ...(saved.contacto || {}) },
    terminos: { ...defaults.terminos, ...(saved.terminos || {}) },
    privacidad: { ...defaults.privacidad, ...(saved.privacidad || {}) }
  };
}

module.exports = {
  getDefaultSectionsForStore,
  getStoreSections
};
