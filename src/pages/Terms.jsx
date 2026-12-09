import LegalPage from '../components/LegalPage'

const SECTIONS = [
  {
    fr: {
      title: 'Nos services',
      body: [
        'Oasis-Doc vous accompagne dans vos démarches documentaires : légalisation et certification, obtention d’actes et de documents administratifs ou judiciaires, traduction officielle et préparation de dossiers d’équivalence de diplômes.',
        'Nous agissons comme intermédiaire. Les documents, légalisations, équivalences et décisions sont toujours délivrés par l’autorité ou l’organisme officiel compétent, qui reste seul juge de sa décision.'
      ]
    },
    en: {
      title: 'Our services',
      body: [
        'Oasis-Doc helps you with your document procedures: legalisation and certification, retrieval of civil, administrative or court documents, official translation and preparation of diploma equivalence files.',
        'We act as an intermediary. Documents, legalisations, equivalences and decisions are always issued by the competent official authority or body, which alone decides.'
      ]
    }
  },
  {
    fr: {
      title: 'Votre commande',
      body: [
        'Vous passez commande depuis le site en remplissant le formulaire de chaque service et en joignant les documents demandés. Une référence de commande vous est donnée pour le suivi.',
        'Vous vous engagez à fournir des informations exactes et des documents authentiques et lisibles. Un document faux ou modifié entraîne l’arrêt du traitement, sans remboursement des frais déjà engagés.',
        'Pour certains services (légalisation, certification), l’autorité doit voir l’original : ces services portent la mention « Original à remettre ». Certaines démarches demandent votre présence (biométrie, légalisation de signature) ; nous vous indiquons alors où et quand vous présenter.'
      ]
    },
    en: {
      title: 'Your order',
      body: [
        'You order on the site by filling in each service’s form and attaching the requested documents. You receive an order reference for tracking.',
        'You agree to give accurate information and authentic, readable documents. A false or altered document stops the processing, with no refund of costs already incurred.',
        'For some services (legalisation, certification), the authority must see the original: these services are marked “Original required”. Some procedures require you in person (biometrics, signature legalisation); we then tell you where and when to go.'
      ]
    }
  },
  {
    fr: {
      title: 'Prix et paiement',
      body: [
        'Les prix sont affichés en francs CFA (FCFA). Ils comprennent nos frais de service et, lorsqu’ils sont indiqués, les frais officiels (timbres, vignettes, droits) que nous réglons pour vous. Le prix final peut dépendre du nombre de pages, de copies ou de documents, de l’option express et du mode de livraison.',
        'Les frais des organismes étrangers (WES, ENIC-NARIC…) sont payés directement par vous à ces organismes, sauf mention contraire.',
        'Pour les services « Sur devis », nous vous communiquons le prix avant tout paiement ; vous ne payez qu’après l’avoir accepté.',
        'Le paiement se fait par Mobile Money (MTN, Orange) ou par les autres moyens indiqués sur le site. Vous envoyez ensuite la preuve de paiement sur WhatsApp avec votre référence. Le traitement commence une fois le paiement confirmé par notre équipe.'
      ]
    },
    en: {
      title: 'Prices and payment',
      body: [
        'Prices are shown in CFA francs (FCFA). They include our service fee and, when stated, the official fees (stamps, vignettes, duties) we pay for you. The final price can depend on the number of pages, copies or documents, the express option and the delivery mode.',
        'Fees of foreign bodies (WES, ENIC-NARIC…) are paid by you directly to those bodies, unless stated otherwise.',
        'For “On quote” services, we send you the price before any payment; you only pay once you accept it.',
        'Payment is made by Mobile Money (MTN, Orange) or by the other methods shown on the site. You then send the payment proof on WhatsApp with your reference. Processing starts once our team confirms the payment.'
      ]
    }
  },
  {
    fr: {
      title: 'Délais',
      body: [
        'Chaque service indique un délai, compté à partir de la confirmation du paiement et de la réception de toutes les pièces. Ce délai est indicatif : les administrations et organismes officiels ont leurs propres délais, qui ne dépendent pas de nous.',
        'Nous vous informons de l’avancement de votre dossier et de tout retard dont nous avons connaissance.'
      ]
    },
    en: {
      title: 'Timelines',
      body: [
        'Each service shows a timeline, counted from payment confirmation and receipt of all documents. This timeline is a guide: administrations and official bodies have their own timelines, which we do not control.',
        'We keep you informed of your file’s progress and of any delay we know about.'
      ]
    }
  },
  {
    fr: {
      title: 'Annulation et remboursement',
      body: [
        'Vous pouvez annuler une commande tant que son traitement n’a pas commencé : contactez-nous sur WhatsApp avec votre référence. Le montant payé vous est alors remboursé.',
        'Une fois le traitement commencé, les frais officiels déjà réglés et le travail déjà réalisé ne sont pas remboursables.',
        'Un refus de l’autorité ou de l’organisme officiel n’ouvre pas droit à remboursement lorsque le dossier a été traité correctement. Si une erreur vient de notre part, nous la corrigeons sans frais supplémentaires.'
      ]
    },
    en: {
      title: 'Cancellation and refund',
      body: [
        'You can cancel an order as long as processing has not started: contact us on WhatsApp with your reference. The amount paid is then refunded.',
        'Once processing has started, official fees already paid and work already done are not refundable.',
        'A refusal by the official authority or body does not give a right to a refund when the file was handled correctly. If the error is ours, we correct it at no extra cost.'
      ]
    }
  },
  {
    fr: {
      title: 'Livraison et retrait',
      body: [
        'Vous choisissez à la commande le retrait à l’agence ou la livraison, selon les options proposées. Les documents numériques sont disponibles dans « Mes commandes ».',
        'Pensez à vérifier vos documents dès leur réception et à nous signaler rapidement toute erreur.'
      ]
    },
    en: {
      title: 'Delivery and pick-up',
      body: [
        'When ordering, you choose pick-up at our office or delivery, depending on the options offered. Digital documents are available in “My orders”.',
        'Please check your documents as soon as you receive them and tell us quickly about any error.'
      ]
    }
  },
  {
    fr: {
      title: 'Votre compte',
      body: [
        'Vous êtes responsable de la confidentialité de votre mot de passe. Prévenez-nous si vous pensez que quelqu’un a accès à votre compte.'
      ]
    },
    en: {
      title: 'Your account',
      body: [
        'You are responsible for keeping your password secret. Tell us if you think someone else has access to your account.'
      ]
    }
  },
  {
    fr: {
      title: 'Données personnelles',
      body: [
        'Le traitement de vos données et de vos documents est expliqué dans notre politique de confidentialité.'
      ]
    },
    en: {
      title: 'Personal data',
      body: [
        'How we handle your data and documents is explained in our privacy policy.'
      ]
    }
  },
  {
    fr: {
      title: 'Modifications',
      body: [
        'Nous pouvons mettre à jour ces conditions. La version applicable à votre commande est celle en ligne au moment où vous la passez.'
      ]
    },
    en: {
      title: 'Changes',
      body: [
        'We may update these terms. The version that applies to your order is the one online when you place it.'
      ]
    }
  }
]

export default function Terms() {
  return (
    <LegalPage
      titleFr="Conditions générales"
      titleEn="Terms and conditions"
      updated={{ fr: '26 novembre 2026', en: 'November 26, 2026' }}
      introFr="En passant une commande sur Oasis-Doc, vous acceptez les conditions ci-dessous. Elles sont écrites simplement, pour que vous sachiez à quoi vous attendre."
      introEn="By placing an order on Oasis-Doc, you accept the terms below. They are written simply, so you know what to expect."
      sections={SECTIONS}
    />
  )
}
