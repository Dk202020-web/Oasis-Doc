import LegalPage from '../components/LegalPage'

const SECTIONS = [
  {
    fr: {
      title: 'Les données que nous recevons',
      body: [
        'Votre compte : nom complet, adresse email, numéro de téléphone et mot de passe (le mot de passe est chiffré, nous ne pouvons pas le lire).',
        'Vos commandes : les services choisis, les informations remplies dans les formulaires (par exemple noms, dates, numéros de dossier), l’adresse de livraison si vous en choisissez une, et les documents que vous envoyez (diplômes, relevés, actes d’état civil, pièces d’identité, documents judiciaires…).',
        'Vos échanges avec nous sur WhatsApp, y compris les preuves de paiement.'
      ]
    },
    en: {
      title: 'The data we receive',
      body: [
        'Your account: full name, email address, phone number and password (the password is encrypted; we cannot read it).',
        'Your orders: the services you choose, the information you enter in the forms (for example names, dates, file numbers), your delivery address if you choose delivery, and the documents you send (diplomas, transcripts, civil status records, ID documents, court documents…).',
        'Your messages with us on WhatsApp, including payment proofs.'
      ]
    }
  },
  {
    fr: {
      title: 'Pourquoi nous les utilisons',
      body: [
        'Uniquement pour traiter vos demandes : constituer vos dossiers, les déposer auprès des administrations et organismes concernés, vous livrer le résultat, vous informer de l’avancement et vous contacter en cas de question.',
        'Nous ne vendons pas vos données et nous ne les utilisons pas pour de la publicité.'
      ]
    },
    en: {
      title: 'Why we use them',
      body: [
        'Only to handle your requests: build your files, submit them to the administrations and bodies concerned, deliver the result, keep you informed and contact you if we have a question.',
        'We do not sell your data and we do not use it for advertising.'
      ]
    }
  },
  {
    fr: {
      title: 'Avec qui elles sont partagées',
      body: [
        'Seulement avec les organismes nécessaires à votre démarche : administrations camerounaises (mairies, tribunaux, ministères dont le MINREX), ambassades, établissements d’enseignement, organismes d’équivalence (WES, ENIC-NARIC, MIFI…) et traducteurs agréés, selon le service commandé.',
        'Le site est hébergé par des prestataires techniques (hébergement du site et base de données) qui stockent les données pour notre compte, sans droit de les utiliser.'
      ]
    },
    en: {
      title: 'Who we share them with',
      body: [
        'Only with the bodies your procedure requires: Cameroonian administrations (city halls, courts, ministries including MINREX), embassies, schools and universities, equivalence bodies (WES, ENIC-NARIC, MIFI…) and sworn translators, depending on the service ordered.',
        'The site is hosted by technical providers (website hosting and database) that store the data on our behalf, with no right to use it.'
      ]
    }
  },
  {
    fr: {
      title: 'Comment vos documents sont protégés',
      body: [
        'Vos fichiers sont stockés dans des espaces privés. Seuls vous et l’équipe Oasis-Doc pouvez les ouvrir, grâce à des liens d’accès temporaires qui expirent après quelques minutes.',
        'Les échanges avec le site sont chiffrés (HTTPS). Le suivi public d’une commande n’affiche que le statut, jamais vos informations personnelles ni vos documents.'
      ]
    },
    en: {
      title: 'How your documents are protected',
      body: [
        'Your files are stored in private spaces. Only you and the Oasis-Doc team can open them, through temporary access links that expire after a few minutes.',
        'All traffic with the site is encrypted (HTTPS). Public order tracking only shows the status, never your personal information or your documents.'
      ]
    }
  },
  {
    fr: {
      title: 'Combien de temps nous les gardons',
      body: [
        'Nous gardons vos données et documents pendant le traitement de votre demande, puis le temps nécessaire pour répondre à vos questions sur ce dossier et respecter nos obligations légales et comptables.',
        'Vous pouvez à tout moment demander la suppression de vos documents une fois votre dossier terminé.'
      ]
    },
    en: {
      title: 'How long we keep them',
      body: [
        'We keep your data and documents while your request is being handled, then as long as needed to answer your questions about that file and to meet our legal and accounting obligations.',
        'You can ask us at any time to delete your documents once your file is complete.'
      ]
    }
  },
  {
    fr: {
      title: 'Vos droits',
      body: [
        'Vous pouvez consulter et corriger les informations de votre compte depuis « Mon compte ».',
        'Pour obtenir une copie de vos données, les faire corriger ou les faire supprimer, écrivez-nous depuis la page Contact. Nous vous répondons dans les meilleurs délais.'
      ]
    },
    en: {
      title: 'Your rights',
      body: [
        'You can view and correct your account information from “My account”.',
        'To get a copy of your data, have it corrected or deleted, write to us from the Contact page. We will answer as soon as possible.'
      ]
    }
  },
  {
    fr: {
      title: 'Stockage dans votre navigateur',
      body: [
        'Le site enregistre dans votre navigateur votre choix de langue, votre session de connexion et la référence de votre dernière commande. Ce ne sont pas des cookies publicitaires et aucun outil de suivi publicitaire n’est utilisé.'
      ]
    },
    en: {
      title: 'Storage in your browser',
      body: [
        'The site saves your language choice, your sign-in session and your last order reference in your browser. These are not advertising cookies and no advertising tracker is used.'
      ]
    }
  },
  {
    fr: {
      title: 'Modifications',
      body: [
        'Nous pouvons mettre à jour cette politique. La date de dernière mise à jour est indiquée en haut de la page.'
      ]
    },
    en: {
      title: 'Changes',
      body: [
        'We may update this policy. The date of the last update is shown at the top of the page.'
      ]
    }
  }
]

export default function Privacy() {
  return (
    <LegalPage
      titleFr="Politique de confidentialité"
      titleEn="Privacy policy"
      updated={{ fr: '26 novembre 2026', en: 'November 26, 2026' }}
      introFr="Oasis-Doc traite des documents personnels et sensibles. Cette page explique simplement quelles données nous recevons, pourquoi, et comment nous les protégeons."
      introEn="Oasis-Doc handles personal and sensitive documents. This page explains simply what data we receive, why, and how we protect it."
      sections={SECTIONS}
    />
  )
}
