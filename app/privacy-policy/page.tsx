"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Icon } from "@iconify/react";
import ThemeShell from "@/components/theme/ThemeShell";

type InlineMark = "bold" | "italic";

type InlineToken =
  | { t: "text"; v: string; m?: InlineMark[] }
  | { t: "code"; v: string }
  | { t: "br" }
  | { t: "link"; v: string; href: string; m?: InlineMark[] };

type SectionBlock =
  | { kind: "h3"; id: string; title: string }
  | { kind: "h4"; id: string; title: string }
  | { kind: "p"; content: InlineToken[] }
  | { kind: "list"; ordered: boolean; items: InlineToken[][] }
  | { kind: "blockquote"; paragraphs: InlineToken[][] }
  | { kind: "table"; headers: InlineToken[][]; rows: InlineToken[][][] };

interface SubheadingItem {
  id: string;
  title: string;
}

interface LegalSection {
  id: string;
  number: string | null;
  title: string;
  fullTitle: string;
  subheadings: SubheadingItem[];
  blocks: SectionBlock[];
}

interface LegalDocumentData {
  title: string;
  effectiveMeta: string;
  sections: LegalSection[];
}

const PAGE_CONFIG = {
  "docType": "privacy",
  "shortTitle": "your privacy & cookies",
  "heroIcon": "solar:shield-keyhole-bold",
  "heroSubtitle": "Plain-language details on what personal data we collect, how cookies work (off until you agree), how we safeguard your identity, and the rights you hold everywhere.",
  "companionHref": "/terms-and-conditions",
  "companionLabel": "Terms of Service"
};

const DOCUMENT_DATA = ({
  "title": "HiilBox Privacy Policy",
  "effectiveMeta": "Effective date: 22 December 2026 · Version 2.0 (Combined Privacy and Cookie Policy)",
  "sections": [
    {"id": "welcome-to-hiilbox", "number": null, "title": "Welcome to HiilBox", "fullTitle": "Welcome to HiilBox", "subheadings": [], "blocks": [{"kind": "p", "content": [{"t": "text", "v": "At HiilBox, people trust us with their stories, their generosity and their personal information. We take that trust seriously. This Privacy Policy explains, in plain language, what personal data we collect when you use HiilBox, how we use cookies and similar tools, why we need this information, who we share it with, how long we keep it and the choices and rights you have."}]}, {"kind": "p", "content": [{"t": "text", "v": "This Privacy Policy applies to everyone who uses HiilBox: people who start Fundraisers, people who donate, Beneficiaries, representatives of Organizations and visitors to our website. It also covers people whose information appears in a Fundraiser, even if they do not have an Account. Our promise on cookies is simple: "}, {"t": "text", "v": "apart from the cookies we need to run the Platform safely, we do not use any cookie until you agree, wherever you live.", "m": ["bold"]}, {"t": "text", "v": " If you have any questions, please contact us at "}, {"t": "link", "v": "support@hiilbox.com", "href": "mailto:support@hiilbox.com"}, {"t": "text", "v": "."}]}]},
    {"id": "introduction", "number": "1", "title": "Introduction", "fullTitle": "1. Introduction", "subheadings": [{"id": "who-we-are", "title": "1.1 Who we are"}, {"id": "what-this-privacy-policy-covers", "title": "1.2 What this Privacy Policy covers"}, {"id": "how-this-privacy-policy-fits-with-our-terms", "title": "1.3 How this Privacy Policy fits with our Terms"}], "blocks": [{"kind": "h3", "id": "who-we-are", "title": "1.1 Who we are"}, {"kind": "p", "content": [{"t": "text", "v": "HiilBox LTD (“HiilBox”, “we”, “us” or “our”) runs the HiilBox crowdfunding platform. HiilBox is a technology company based in Hargeisa, and anyone in the world can use our Platform. We decide why and how your personal data and cookies are used on the Platform, so we are responsible for them (in data protection language, we are the “controller”)."}]}, {"kind": "h3", "id": "what-this-privacy-policy-covers", "title": "1.2 What this Privacy Policy covers"}, {"kind": "p", "content": [{"t": "text", "v": "This Privacy Policy applies whenever we collect or use personal data or cookies through hiilbox.com and its pages, our mobile apps when we release them, our checkout, our emails, SMS and WhatsApp messages, and our customer support (together, the “Platform”). We do not have a mobile app yet; when we release one, this Privacy Policy will apply to it as explained in section 4.5."}]}, {"kind": "p", "content": [{"t": "text", "v": "It does not cover the websites, apps or services of other companies, such as the Payment Gateways you pay with or social media sites where a Fundraiser is shared, even when you reach them through a link on HiilBox. Their own privacy and cookie policies apply to them (sections 9.4 and 15)."}]}, {"kind": "h3", "id": "how-this-privacy-policy-fits-with-our-terms", "title": "1.3 How this Privacy Policy fits with our Terms"}, {"kind": "p", "content": [{"t": "text", "v": "This Privacy Policy forms part of "}, {"t": "link", "v": "our Terms of Service", "href": "/terms-and-conditions"}, {"t": "text", "v": " and includes our full cookie disclosures in section 9. Words that start with a capital letter, such as Account, Donation, Fundraiser, Organizer, Donor, Payment Gateway and Payout Account, have the meanings given in section 2 of "}, {"t": "link", "v": "our Terms of Service", "href": "/terms-and-conditions"}, {"t": "text", "v": ". If our Terms and this Privacy Policy say different things about personal data or cookies, this Privacy Policy applies."}]}]},
    {"id": "definitions", "number": "2", "title": "Definitions", "fullTitle": "2. Definitions", "subheadings": [{"id": "general-privacy-terms", "title": "2.1 General privacy terms"}, {"id": "cookie-and-tracking-terms", "title": "2.2 Cookie and tracking terms"}], "blocks": [{"kind": "p", "content": [{"t": "text", "v": "In this Privacy Policy, the words below have these meanings. Other capitalized words have the meanings given in "}, {"t": "link", "v": "our Terms of Service", "href": "/terms-and-conditions"}, {"t": "text", "v": "."}]}, {"kind": "h3", "id": "general-privacy-terms", "title": "2.1 General privacy terms"}, {"kind": "table", "headers": [[{"t": "text", "v": "Word", "m": ["bold"]}], [{"t": "text", "v": "What it means", "m": ["bold"]}]], "rows": [[[{"t": "text", "v": "Personal data"}], [{"t": "text", "v": "Any information about a person who can be identified from it, directly or together with other information. Examples are a name, phone number, ID number, photo, IP address or Donation record"}]], [[{"t": "text", "v": "Processing"}], [{"t": "text", "v": "Anything done with personal data, such as collecting, storing, using, sharing or deleting it"}]], [[{"t": "text", "v": "Sensitive data"}], [{"t": "text", "v": "Personal data that needs extra care, such as health information, religious beliefs, identity documents and facial images used for verification"}]], [[{"t": "text", "v": "Service provider"}], [{"t": "text", "v": "A company that does work for us under our instructions, such as hosting, sending messages or analytics, and that may use your data only for that work"}]], [[{"t": "text", "v": "Payment partner"}], [{"t": "text", "v": "A licensed Payment Gateway or settlement partner that collects Donations or sends payouts, such as SifaloPay and our mobile money providers"}]], [[{"t": "text", "v": "Authority"}], [{"t": "text", "v": "A court, regulator, the Central Bank of Somaliland and its Financial Intelligence Unit, the police or another public body with legal power to require information"}]]]}, {"kind": "h3", "id": "cookie-and-tracking-terms", "title": "2.2 Cookie and tracking terms"}, {"kind": "p", "content": [{"t": "text", "v": "A cookie is a small text file that a website saves on your browser or device when you visit it. The next time you visit, the website can read the cookie and recognize your browser or remember something about your visit. Other tools work in a similar way, and in this Privacy Policy we call them all “cookies”."}]}, {"kind": "table", "headers": [[{"t": "text", "v": "Word", "m": ["bold"]}], [{"t": "text", "v": "What it means", "m": ["bold"]}]], "rows": [[[{"t": "text", "v": "First-party cookie"}], [{"t": "text", "v": "A cookie set by HiilBox on hiilbox.com"}]], [[{"t": "text", "v": "Third-party cookie"}], [{"t": "text", "v": "A cookie set by another company, such as our hosting and security provider, an analytics or advertising tool, or a Payment Gateway"}]], [[{"t": "text", "v": "Session cookie"}], [{"t": "text", "v": "A cookie that is deleted when you close your browser"}]], [[{"t": "text", "v": "Persistent cookie"}], [{"t": "text", "v": "A cookie that stays on your device for a set time, or until you delete it"}]], [[{"t": "text", "v": "Local storage"}], [{"t": "text", "v": "Space in your browser where a website can save small amounts of information, such as your settings, in a similar way to a cookie"}]], [[{"t": "text", "v": "Pixel or tag"}], [{"t": "text", "v": "A tiny piece of code or an invisible image on a web page or in an email that tells a tool when the page has been viewed or the email has been opened"}]], [[{"t": "text", "v": "Tracking link"}], [{"t": "text", "v": "A link that records that it has been clicked, so we know which email or advert brought you to HiilBox"}]], [[{"t": "text", "v": "Software development kit (SDK)"}], [{"t": "text", "v": "A piece of code inside a mobile app that does the same kind of job as a cookie, for example to report crashes or measure use"}]], [[{"t": "text", "v": "Device identifier"}], [{"t": "text", "v": "A code linked to your phone or tablet, such as its advertising identifier, that apps can use to recognize the device"}]]]}]},
    {"id": "hiilbox-is-a-public-platform", "number": "3", "title": "HiilBox Is a Public Platform", "fullTitle": "3. HiilBox Is a Public Platform", "subheadings": [], "blocks": [{"kind": "p", "content": [{"t": "text", "v": "HiilBox exists so that people can share a need and others can help. That means some information is public by design. Fundraiser pages can be seen by anyone, shared on social media and found through search engines. Please think carefully about what you post."}]}, {"kind": "table", "headers": [[{"t": "text", "v": "Public: anyone can see it", "m": ["bold"]}], [{"t": "text", "v": "Private: never published", "m": ["bold"]}]], "rows": [[[{"t": "text", "v": "The Fundraiser’s title, story, photos, videos, category, target, amount raised and updates"}], [{"t": "text", "v": "Identity documents, selfies and the results of our identity checks"}]], [[{"t": "text", "v": "The Organizer’s name and, for Organizations, the Organization’s name"}], [{"t": "text", "v": "Evidence you give us during our review, such as hospital estimates or budgets"}]], [[{"t": "text", "v": "Donor names, unless the Donor chooses to hide their name"}], [{"t": "text", "v": "Phone numbers, email addresses and home addresses"}]], [[{"t": "text", "v": "Donation amounts, and any message a Donor adds to a Donation"}], [{"t": "text", "v": "Payment references and payment results"}]], [[{"t": "text", "v": "Comments, and the profile name and photo you choose for your Account"}], [{"t": "text", "v": "Payout Account details and HiilBox Wallet records"}]], [[], [{"t": "text", "v": "Tips to HiilBox, and our compliance and fraud records"}]]]}, {"kind": "p", "content": [{"t": "text", "v": "Hiding your name as a Donor.", "m": ["bold"]}, {"t": "text", "v": " When you donate, you can choose to hide your name from the public. If you do, neither the public nor the Organizer will see your name. They will see only the amount and any message you add. We still keep your details, because the law requires it (section 12)."}]}, {"kind": "p", "content": [{"t": "text", "v": "Information that others post about you.", "m": ["bold"]}, {"t": "text", "v": " An Organizer may post information about a Beneficiary, such as their name, photo or situation. Organizers must have the Beneficiary’s permission, or the authority to act for them, before posting it (Terms 6.1(d)). If you are named or shown in a Fundraiser and did not agree to it, please tell us at "}, {"t": "link", "v": "support@hiilbox.com", "href": "mailto:support@hiilbox.com"}, {"t": "text", "v": " and we will review it quickly."}]}, {"kind": "p", "content": [{"t": "text", "v": "Once something is public.", "m": ["bold"]}, {"t": "text", "v": " When a Fundraiser closes, its page stays public on the Platform, so that Donors and others can still see it, until the Organizer asks us to remove it. If you remove content or we remove a Fundraiser at your request, we take it off the Platform, but copies that other people have already shared, or that search engines have stored, may stay online for some time. We cannot fully control those copies."}]}]},
    {"id": "information-we-collect", "number": "4", "title": "Information We Collect", "fullTitle": "4. Information We Collect", "subheadings": [{"id": "information-you-give-us", "title": "4.1 Information you give us"}, {"id": "information-we-receive-from-others", "title": "4.2 Information we receive from others"}, {"id": "information-we-collect-automatically", "title": "4.3 Information we collect automatically"}, {"id": "sensitive-information", "title": "4.4 Sensitive information"}, {"id": "our-mobile-apps", "title": "4.5 Our mobile apps"}], "blocks": [{"kind": "p", "content": [{"t": "text", "v": "We collect only the information we need to run the Platform safely, to meet our legal duties and, where you agree, to keep in touch with you."}]}, {"kind": "h3", "id": "information-you-give-us", "title": "4.1 Information you give us"}, {"kind": "p", "content": [{"t": "text", "v": "When you create an Account.", "m": ["bold"]}, {"t": "text", "v": " Your name, email address, phone number, password (which we store in scrambled, encrypted form) and, if you choose, a profile photo."}]}, {"kind": "p", "content": [{"t": "text", "v": "When you start a Fundraiser as an Organizer.", "m": ["bold"]}, {"t": "text", "v": " Your full legal name, nationality, phone number, email and address or location; your national identity card or passport; a live selfie or short video check; your Fundraiser’s title, story, category, purpose, target, currency, duration and spending plan; evidence of the need, such as a hospital estimate, school fee statement or project budget; and your Payout Account details (Terms 6.1(a))."}]}, {"kind": "p", "content": [{"t": "text", "v": "When you raise money for someone else.", "m": ["bold"]}, {"t": "text", "v": " The Beneficiary’s name, contact details or location, their identity document or other evidence, your relationship to them, and their consent or your authority to act for them (Terms 6.1(d)). If a Beneficiary is approved to receive payouts directly, we collect the same identity and Payout Account information from them as from an Organizer (Terms 7.3)."}]}, {"kind": "p", "content": [{"t": "text", "v": "When an Organization raises money.", "m": ["bold"]}, {"t": "text", "v": " The Organization’s registered name and number, registration certificate, address, activities, the people who own or control it, its representative’s written authority and the representative’s own identity details (Terms 6.1(e)). For a religious or community group that is not registered, we also collect the permission letter and details of the named, verified people who are accountable for the money."}]}, {"kind": "p", "content": [{"t": "text", "v": "When you donate.", "m": ["bold"]}, {"t": "text", "v": " Your name and email address, the Fundraiser you support, the amount, currency, any Tip and any message you add, and whether you want your name hidden. This is the "}, {"t": "text", "v": "Basic", "m": ["bold"]}, {"t": "text", "v": " level of checks, which applies to Donations below USD 10,000 in a 12-month period (Terms 6.2(b))."}]}, {"kind": "p", "content": [{"t": "text", "v": "When Enhanced checks apply.", "m": ["bold"]}, {"t": "text", "v": " If your Donations reach USD 10,000 or more in a 12-month period, or a risk trigger applies (such as being a politically exposed person, a high-risk location or an unusual giving pattern), we also ask for your date of birth, address, a government identity document, where the money comes from and your relationship to the Organizer or Beneficiary (Terms 6.2(b))."}]}, {"kind": "p", "content": [{"t": "text", "v": "When you contact us.", "m": ["bold"]}, {"t": "text", "v": " The messages, documents and recordings you send us by email, chat, SMS, WhatsApp or phone, and our replies. This includes reports you make about a Fundraiser and any complaint, privacy request or dispute."}]}, {"kind": "p", "content": [{"t": "text", "v": "When you take part in other activities.", "m": ["bold"]}, {"t": "text", "v": " Your answers if you choose to fill in a survey, enter feedback or join an event or campaign we run."}]}, {"kind": "h3", "id": "information-we-receive-from-others", "title": "4.2 Information we receive from others"}, {"kind": "p", "content": [{"t": "text", "v": "From Payment Gateways and our settlement partner.", "m": ["bold"]}, {"t": "text", "v": " Your payment is handled entirely by the Payment Gateway you choose. The Payment Gateway collects and processes 100% of your payment information, such as your mobile money number, PIN, card number, expiry date and security code, under its own security standards and privacy policy. "}, {"t": "text", "v": "We do not see, receive or store this payment information.", "m": ["bold"]}, {"t": "text", "v": " We receive only the details you enter in our checkout form, such as your name, email address, the Fundraiser, the amount, the currency, any Tip and any message, together with the result of the payment (for example, whether it succeeded) and its payment reference. SifaloPay, our card gateway and settlement partner, also sends us settlement and refund records so that we can match each Donation to the right Fundraiser."}]}, {"kind": "p", "content": [{"t": "text", "v": "From identity checks.", "m": ["bold"]}, {"t": "text", "v": " Our team checks the identity documents you give us. Where it is available for your document, we confirm the details with the national identity system through a secure, encrypted connection. We receive back only what is needed to confirm that the document is genuine and belongs to you."}]}, {"kind": "p", "content": [{"t": "text", "v": "From screening lists.", "m": ["bold"]}, {"t": "text", "v": " We check names against sanctions lists, including United Nations Security Council lists, and lists of politically exposed persons. We may also review public information, such as news reports, when a Fundraiser or payment needs a closer look."}]}, {"kind": "p", "content": [{"t": "text", "v": "From other users.", "m": ["bold"]}, {"t": "text", "v": " Organizers give us information about Beneficiaries. Organizations give us information about their representatives and the people who control them. Other users may also report a Fundraiser or send us information about it."}]}, {"kind": "p", "content": [{"t": "text", "v": "From Authorities.", "m": ["bold"]}, {"t": "text", "v": " We may receive information or requests from an Authority, for example as part of an investigation."}]}, {"kind": "p", "content": [{"t": "text", "v": "From social media and messaging services.", "m": ["bold"]}, {"t": "text", "v": " If you contact us through a social media page or WhatsApp, we receive your profile name, number and the message you send, under that service’s own settings."}]}, {"kind": "h3", "id": "information-we-collect-automatically", "title": "4.3 Information we collect automatically"}, {"kind": "p", "content": [{"t": "text", "v": "When you use the Platform, we and our service providers automatically collect:"}]}, {"kind": "list", "ordered": false, "items": [[{"t": "text", "v": "Device and connection information:", "m": ["bold"]}, {"t": "text", "v": " your IP address, browser type, device type, operating system, language settings and similar technical details;"}], [{"t": "text", "v": "Approximate location:", "m": ["bold"]}, {"t": "text", "v": " your general location, such as your city or country, based on your IP address. We use it for security, fraud checks and to record where a checkout took place. We do not collect your precise location;"}], [{"t": "text", "v": "How you use the Platform:", "m": ["bold"]}, {"t": "text", "v": " the pages you view, the links you click, the time you spend, the Fundraisers you look at and share, and errors you meet;"}], [{"t": "text", "v": "Security records:", "m": ["bold"]}, {"t": "text", "v": " log-in times, failed log-in attempts, one-time code checks and changes to your Account or Payout Account;"}], [{"t": "text", "v": "Cookies and similar tools:", "m": ["bold"]}, {"t": "text", "v": " small files and code that keep the Platform secure, remember your settings and, with your permission, tell us how the Platform is used (section 9)."}]]}, {"kind": "h3", "id": "sensitive-information", "title": "4.4 Sensitive information"}, {"kind": "p", "content": [{"t": "text", "v": "Some information on HiilBox is sensitive, and we handle it with extra care:"}]}, {"kind": "list", "ordered": false, "items": [[{"t": "text", "v": "Health information.", "m": ["bold"]}, {"t": "text", "v": " Medical Fundraisers often describe an illness or treatment. Please share only what is needed to explain the need, and only with the Beneficiary’s permission. Medical evidence you give us for our review, such as a hospital estimate, is never published."}], [{"t": "text", "v": "Religious information.", "m": ["bold"]}, {"t": "text", "v": " A Fundraiser for a mosque, Quran school or Ramadan programme, or a Donation you describe as zakat or sadaqah, may show your religious beliefs. We use this only to run the Fundraiser and process your Donation."}], [{"t": "text", "v": "Identity documents and selfies.", "m": ["bold"]}, {"t": "text", "v": " We use these only to verify your identity and prevent fraud. Our trained staff compare your selfie with your document photo by hand. We do not use automated face recognition and we do not create facial templates."}]]}, {"kind": "p", "content": [{"t": "text", "v": "We use sensitive data only where you have chosen to share it, where you have given your explicit consent, or where the law requires or allows it, for example to prevent fraud or money laundering. "}, {"t": "text", "v": "We do not use cookies to build advertising profiles based on the medical, religious or other sensitive Fundraisers you view or support.", "m": ["bold"]}]}, {"kind": "h3", "id": "our-mobile-apps", "title": "4.5 Our mobile apps"}, {"kind": "p", "content": [{"t": "text", "v": "We do not have a mobile app yet. When we release one, this Privacy Policy will apply to it:"}]}, {"kind": "list", "ordered": false, "items": [[{"t": "text", "v": "SDKs instead of cookies.", "m": ["bold"]}, {"t": "text", "v": " Apps use SDKs in place of cookies. They fall into the same four categories as our website cookies (section 9.2) and follow the same rule: only strictly necessary SDKs, such as those that keep you signed in, protect your Account, report crashes and deliver the notifications you allow, run without your consent;"}], [{"t": "text", "v": "Your choice in the app.", "m": ["bold"]}, {"t": "text", "v": " The app will ask for your choice when you first open it, with the same options as our website banner, and you can change it at any time in the app’s privacy settings;"}], [{"t": "text", "v": "Device identifiers.", "m": ["bold"]}, {"t": "text", "v": " We will not access your device’s advertising identifier unless you allow it, both in the app and in your phone’s own settings, such as “Allow apps to request to track” on Apple devices or “Delete advertising ID” on Android devices;"}], [{"t": "text", "v": "App permissions.", "m": ["bold"]}, {"t": "text", "v": " The app will ask your permission before it uses your camera (for example, to take a selfie or photograph a document), your photos or notifications. We will not access your contacts or your precise location unless a feature clearly needs it and you agree. You can turn these permissions off at any time in your phone settings;"}], [{"t": "text", "v": "App store details.", "m": ["bold"]}, {"t": "text", "v": " The privacy details on the app’s page in the Apple App Store and Google Play will match this Privacy Policy."}]]}, {"kind": "p", "content": [{"t": "text", "v": "If our app needs to collect any new kind of information or use a new kind of SDK that this Privacy Policy does not describe, we will update this Privacy Policy first."}]}]},
    {"id": "how-we-use-your-information", "number": "5", "title": "How We Use Your Information", "fullTitle": "5. How We Use Your Information", "subheadings": [], "blocks": [{"kind": "p", "content": [{"t": "text", "v": "We use personal data only for clear purposes and only when we have a lawful reason. The table below explains what we do, and the lawful reason for each use."}]}, {"kind": "table", "headers": [[{"t": "text", "v": "What we use it for", "m": ["bold"]}], [{"t": "text", "v": "Examples", "m": ["bold"]}], [{"t": "text", "v": "Our lawful reason", "m": ["bold"]}]], "rows": [[[{"t": "text", "v": "Providing the Platform"}], [{"t": "text", "v": "Creating your Account, publishing your Fundraiser, processing your Donation, showing your HiilBox Wallet, sending payouts and receipts, and running strictly necessary cookies"}], [{"t": "text", "v": "To perform our agreement with you (our Terms)"}]], [[{"t": "text", "v": "Verifying identity and reviewing Fundraisers"}], [{"t": "text", "v": "Checking identity documents and selfies, checking evidence of need, confirming an Organization’s registration and authority"}], [{"t": "text", "v": "To meet our legal duties, and our legitimate interest in keeping the Platform safe"}]], [[{"t": "text", "v": "Preventing fraud, money laundering and terrorist financing"}], [{"t": "text", "v": "Screening against sanctions and politically exposed persons lists, monitoring Donations and payouts, Enhanced checks, holds and investigations"}], [{"t": "text", "v": "To meet our legal duties under anti-money laundering law, and our legitimate interest in protecting users"}]], [[{"t": "text", "v": "Keeping the Platform secure"}], [{"t": "text", "v": "Detecting suspicious log-ins, protecting Accounts and Payout Accounts, stopping bots and attacks with strictly necessary cookies, fixing errors"}], [{"t": "text", "v": "Our legitimate interest in security, and our legal duties"}]], [[{"t": "text", "v": "Service messages"}], [{"t": "text", "v": "Verification codes, receipts, payout and security alerts, requests for information, notices about changes to our Terms or this Privacy Policy"}], [{"t": "text", "v": "To perform our agreement with you, and our legal duties"}]], [[{"t": "text", "v": "Customer support"}], [{"t": "text", "v": "Answering your questions, handling reports, complaints and disputes"}], [{"t": "text", "v": "To perform our agreement with you, and our legitimate interest in helping users"}]], [[{"t": "text", "v": "Remembering settings and improving the Platform"}], [{"t": "text", "v": "Remembering your language and currency, understanding how people use HiilBox, testing new features, fixing problems, producing statistics"}], [{"t": "text", "v": "Your consent for preference and analytics cookies, and our legitimate interest in improving our services"}]], [[{"t": "text", "v": "Marketing and appeals"}], [{"t": "text", "v": "Sending news, appeals and suggestions about Fundraisers by email, SMS or WhatsApp, and measuring our advertising using marketing cookies"}], [{"t": "text", "v": "Your consent, which you can withdraw at any time"}]], [[{"t": "text", "v": "Legal and regulatory matters"}], [{"t": "text", "v": "Keeping records, answering lawful requests from Authorities, handling legal claims, enforcing our Terms"}], [{"t": "text", "v": "To meet our legal duties, and our legitimate interest in protecting our rights"}]]]}, {"kind": "p", "content": [{"t": "text", "v": "We do not sell or rent your personal data", "m": ["bold"]}, {"t": "text", "v": ", and we do not let advertisers use it or our cookies for their own purposes."}]}]},
    {"id": "identity-checks-fraud-prevention-and-automated-decisions", "number": "6", "title": "Identity Checks, Fraud Prevention and Automated Decisions", "fullTitle": "6. Identity Checks, Fraud Prevention and Automated Decisions", "subheadings": [], "blocks": [{"kind": "p", "content": [{"t": "text", "v": "Identity checks are done by people.", "m": ["bold"]}, {"t": "text", "v": " Our team checks identity documents and selfies by hand, as explained in sections 4.2 and 4.4. We do not use an outside identity verification company."}]}, {"kind": "p", "content": [{"t": "text", "v": "Our systems help us spot risk.", "m": ["bold"]}, {"t": "text", "v": " Our systems may flag Donations, payouts or Accounts that meet certain rules, for example when one Donor gives more than 50% of a Fundraiser’s target, makes more than 25 Donations in any 7 days, or reaches the Enhanced level (Terms 6.2(c)). They may also flag a new Payout Account, an unusual location or a name that is similar to one on a sanctions list."}]}, {"kind": "p", "content": [{"t": "text", "v": "A person makes the decision.", "m": ["bold"]}, {"t": "text", "v": " We do not make decisions that have a legal or similarly significant effect on you, such as refusing a Fundraiser, closing an Account or holding a payout, based only on automated processing. A trained member of our team reviews each flag before we act. If we make a decision you disagree with, you can ask us to look at it again under section 19 of our Terms."}]}, {"kind": "p", "content": [{"t": "text", "v": "When we cannot explain.", "m": ["bold"]}, {"t": "text", "v": " Anti-money laundering law forbids us from telling anyone that a suspicious activity report has been made or that an investigation is under way. In those cases, we may not be able to give you every reason for a decision, or to show you every record we hold about it (Terms 14.4)."}]}]},
    {"id": "how-we-share-your-information", "number": "7", "title": "How We Share Your Information", "fullTitle": "7. How We Share Your Information", "subheadings": [{"id": "with-the-public-and-other-users", "title": "7.1 With the public and other users"}, {"id": "with-service-providers", "title": "7.2 With service providers"}, {"id": "with-payment-partners", "title": "7.3 With payment partners"}, {"id": "with-authorities-when-the-law-requires-it", "title": "7.4 With Authorities, when the law requires it"}, {"id": "if-our-business-changes", "title": "7.5 If our business changes"}, {"id": "with-your-consent", "title": "7.6 With your consent"}, {"id": "statistics-that-do-not-identify-you", "title": "7.7 Statistics that do not identify you"}], "blocks": [{"kind": "p", "content": [{"t": "text", "v": "We share personal data only in the ways described below, and only as much as is needed."}]}, {"kind": "h3", "id": "with-the-public-and-other-users", "title": "7.1 With the public and other users"}, {"kind": "p", "content": [{"t": "text", "v": "Information on Fundraiser pages is shared with the public, as explained in section 3. Organizers can see the Donations to their Fundraisers, including the Donor’s name (unless the Donor has hidden it), the amount and any message. Organizers do not see Donors’ email addresses, phone numbers or payment details."}]}, {"kind": "h3", "id": "with-service-providers", "title": "7.2 With service providers"}, {"kind": "p", "content": [{"t": "text", "v": "We use carefully chosen service providers to help us run the Platform. They may use your data only to do their work for us, must keep it secure and confidential, and may not use it for their own purposes. We choose providers that offer strong privacy controls and set them to collect no more than we need. They include:"}]}, {"kind": "list", "ordered": false, "items": [[{"t": "text", "v": "Hosting, content delivery and security:", "m": ["bold"]}, {"t": "text", "v": " Cloudflare and other providers that store the Platform, deliver it quickly around the world and protect it from attacks;"}], [{"t": "text", "v": "Messaging:", "m": ["bold"]}, {"t": "text", "v": " local telecom companies that deliver our SMS messages, email service providers, and, when we start using it, the WhatsApp Business service provided by Meta;"}], [{"t": "text", "v": "Analytics:", "m": ["bold"]}, {"t": "text", "v": " tools that help us understand how people use the Platform, such as which pages are visited and where errors happen;"}], [{"t": "text", "v": "Marketing and advertising:", "m": ["bold"]}, {"t": "text", "v": " tools that help us send marketing messages to people who agreed to receive them and measure how well our advertising works;"}], [{"t": "text", "v": "Professional advisers:", "m": ["bold"]}, {"t": "text", "v": " lawyers, auditors and accountants who need the information to advise us, under a duty of confidentiality."}]]}, {"kind": "p", "content": [{"t": "text", "v": "Third-party tools that we use for analytics and marketing also process information under their own privacy policies as well as their contracts with us."}]}, {"kind": "h3", "id": "with-payment-partners", "title": "7.3 With payment partners"}, {"kind": "p", "content": [{"t": "text", "v": "We share the information needed to take your Donation, send payouts, process refunds and chargebacks, and prevent payment fraud with our Payment Gateways and with SifaloPay, our settlement partner. This includes your name, the amount, the payment reference and, for payouts, your Payout Account details. Payment partners also use this information to meet their own legal duties, under their own privacy policies."}]}, {"kind": "h3", "id": "with-authorities-when-the-law-requires-it", "title": "7.4 With Authorities, when the law requires it"}, {"kind": "p", "content": [{"t": "text", "v": "We share personal data with an Authority only when the law requires it, or when we must do so to protect someone’s life or safety. This includes:"}]}, {"kind": "list", "ordered": false, "items": [[{"t": "text", "v": "reporting suspicious activity to the Financial Intelligence Unit of the Central Bank of Somaliland, and answering its requests;"}], [{"t": "text", "v": "answering a court order, a lawful request from the police or a regulator, or another legal process;"}], [{"t": "text", "v": "protecting the rights, property or safety of HiilBox, our users or others, for example to stop fraud."}]]}, {"kind": "p", "content": [{"t": "text", "v": "We check that each request has a proper legal basis and share only what the request requires. Where the law allows, we tell the affected user about a request before we answer it."}]}, {"kind": "h3", "id": "if-our-business-changes", "title": "7.5 If our business changes"}, {"kind": "p", "content": [{"t": "text", "v": "If HiilBox is involved in a merger, sale, restructuring or transfer of all or part of its business, personal data may be transferred to the company that takes over, under the same protections described in this Privacy Policy. We will tell you before your data becomes subject to a different privacy policy."}]}, {"kind": "h3", "id": "with-your-consent", "title": "7.6 With your consent"}, {"kind": "p", "content": [{"t": "text", "v": "We share your data in other ways only if you ask us to or agree to it, for example if you ask us to confirm your Donation to a third party."}]}, {"kind": "h3", "id": "statistics-that-do-not-identify-you", "title": "7.7 Statistics that do not identify you"}, {"kind": "p", "content": [{"t": "text", "v": "We may publish or share combined statistics, such as the total amount raised for education causes in a year, that do not identify any person."}]}]},
    {"id": "messages-email-sms-and-whatsapp", "number": "8", "title": "Messages: Email, SMS and WhatsApp", "fullTitle": "8. Messages: Email, SMS and WhatsApp", "subheadings": [], "blocks": [{"kind": "p", "content": [{"t": "text", "v": "Service messages.", "m": ["bold"]}, {"t": "text", "v": " We send service messages by email, SMS, WhatsApp, phone or in-app notification. They include verification codes, receipts, payout and security alerts, requests for information and notices about changes. You cannot switch these off while you use the Platform, because we need them to keep you and your money safe (Terms 4.5)."}]}, {"kind": "p", "content": [{"t": "text", "v": "Marketing messages.", "m": ["bold"]}, {"t": "text", "v": " We send news, appeals, Fundraiser suggestions and other marketing only if you agree. You can stop them at any time by:"}]}, {"kind": "list", "ordered": false, "items": [[{"t": "text", "v": "clicking the unsubscribe link in any marketing email;"}], [{"t": "text", "v": "replying STOP to a marketing SMS or WhatsApp message; or"}], [{"t": "text", "v": "changing your choices in your Account settings, or emailing "}, {"t": "link", "v": "support@hiilbox.com", "href": "mailto:support@hiilbox.com"}, {"t": "text", "v": "."}]]}, {"kind": "p", "content": [{"t": "text", "v": "Stopping marketing messages does not stop service messages."}]}, {"kind": "p", "content": [{"t": "text", "v": "Email tracking.", "m": ["bold"]}, {"t": "text", "v": " Some marketing emails we send contain a pixel or tracking links that tell us whether the email was opened and which links were clicked. We use them only for people who agreed to receive marketing. You can stop them by turning off images in your email app, or by unsubscribing from marketing emails at any time. Service emails, such as receipts and security alerts, are not used for marketing tracking."}]}, {"kind": "p", "content": [{"t": "text", "v": "WhatsApp.", "m": ["bold"]}, {"t": "text", "v": " When we start using WhatsApp, messages will be sent through the WhatsApp Business service. Meta, which runs WhatsApp, processes these messages under its own terms and privacy policy. We will message you on WhatsApp only if you have given us your number and agreed to it, or if you contact us there first."}]}, {"kind": "p", "content": [{"t": "text", "v": "Stay safe.", "m": ["bold"]}, {"t": "text", "v": " We will never ask for your password, PIN, one-time code or full card number by message or phone. If someone does, it is not us. Please report it to "}, {"t": "link", "v": "support@hiilbox.com", "href": "mailto:support@hiilbox.com"}, {"t": "text", "v": "."}]}]},
    {"id": "cookies-analytics-and-advertising", "number": "9", "title": "Cookies, Analytics and Advertising", "fullTitle": "9. Cookies, Analytics and Advertising", "subheadings": [{"id": "why-we-use-cookies", "title": "9.1 Why we use cookies"}, {"id": "types-of-cookies-we-use", "title": "9.2 Types of cookies we use"}, {"id": "cookies-we-may-use", "title": "9.3 Cookies we may use"}, {"id": "payment-gateway-cookies", "title": "9.4 Payment Gateway cookies"}, {"id": "your-cookie-choices-consent-and-browser-controls", "title": "9.5 Your cookie choices, consent and browser controls"}, {"id": "our-cookie-banner-and-preference-settings", "title": "9.6 Our cookie banner and preference settings"}, {"id": "personal-data-collected-through-cookies", "title": "9.7 Personal data collected through cookies"}], "blocks": [{"kind": "h3", "id": "why-we-use-cookies", "title": "9.1 Why we use cookies"}, {"kind": "p", "content": [{"t": "text", "v": "We use cookies and similar tools on the Platform to:"}]}, {"kind": "list", "ordered": false, "items": [[{"t": "text", "v": "keep you signed in as you move from page to page, and sign you out safely;"}], [{"t": "text", "v": "protect your Account, your Payout Account and our checkout from fraud, misuse and attacks;"}], [{"t": "text", "v": "keep the Platform fast and available, by spreading traffic across our hosting and content delivery network;"}], [{"t": "text", "v": "remember your cookie choices, so that we do not ask you on every page;"}], [{"t": "text", "v": "remember your settings, such as your language and currency, if you agree;"}], [{"t": "text", "v": "count visits and see which pages, Fundraisers and features work well and where errors happen, so we can improve the Platform, if you agree; and"}], [{"t": "text", "v": "measure how well our appeals and advertising work, and show relevant HiilBox Fundraisers on other websites and social media, if you agree."}]]}, {"kind": "h3", "id": "types-of-cookies-we-use", "title": "9.2 Types of cookies we use"}, {"kind": "p", "content": [{"t": "text", "v": "We group our cookies into four categories. These are the same categories you will see in our cookie banner and in “Manage preferences” (section 9.6)."}]}, {"kind": "table", "headers": [[{"t": "text", "v": "Category", "m": ["bold"]}], [{"t": "text", "v": "What they do", "m": ["bold"]}], [{"t": "text", "v": "Who sets them", "m": ["bold"]}], [{"t": "text", "v": "How long they last", "m": ["bold"]}], [{"t": "text", "v": "Your choice", "m": ["bold"]}]], "rows": [[[{"t": "text", "v": "Strictly necessary"}], [{"t": "text", "v": "Keep you signed in, protect your Account and our checkout, stop harmful traffic, keep the Platform running and remember your cookie choices"}], [{"t": "text", "v": "HiilBox and our hosting and security provider"}], [{"t": "text", "v": "From the end of your visit up to 12 months"}], [{"t": "text", "v": "Always on, because the Platform cannot work safely without them"}]], [[{"t": "text", "v": "Preferences"}], [{"t": "text", "v": "Remember your settings, such as your language and currency, and make the Platform easier to use"}], [{"t": "text", "v": "HiilBox"}], [{"t": "text", "v": "Up to 12 months"}], [{"t": "text", "v": "Off until you agree"}]], [[{"t": "text", "v": "Analytics"}], [{"t": "text", "v": "Count visits and show how people use the Platform, such as which pages they view and where errors happen, so we can improve it"}], [{"t": "text", "v": "HiilBox and our analytics tools"}], [{"t": "text", "v": "Up to 13 months"}], [{"t": "text", "v": "Off until you agree"}]], [[{"t": "text", "v": "Marketing"}], [{"t": "text", "v": "Measure our appeals and advertising, and show relevant HiilBox Fundraisers on other websites and social media"}], [{"t": "text", "v": "Our marketing and advertising tools, and the social media sites where we advertise"}], [{"t": "text", "v": "Up to 13 months"}], [{"t": "text", "v": "Off until you agree"}]]]}, {"kind": "list", "ordered": false, "items": [[{"t": "text", "v": "Strictly necessary cookies.", "m": ["bold"]}, {"t": "text", "v": " These cookies are essential. Without them you could not sign in, start a Fundraiser or donate safely. They also help us meet our legal duties to prevent fraud and money laundering. Because the Platform cannot work without them, we do not ask for your consent to use them, but we explain them here. You can block them in your browser, but parts of the Platform will then stop working (section 9.5)."}], [{"t": "text", "v": "Preference cookies.", "m": ["bold"]}, {"t": "text", "v": " These cookies remember choices you make, so that you do not have to make them again on each visit. If you turn them off, the Platform will still work, but it may not remember your settings."}], [{"t": "text", "v": "Analytics cookies.", "m": ["bold"]}, {"t": "text", "v": " These cookies help us understand how the Platform is used, for example how many people visit a page, how they reach it, how long they stay and where they meet errors. We use this information as combined statistics to improve HiilBox. Where our analytics tools allow it, we shorten or mask IP addresses."}], [{"t": "text", "v": "Marketing cookies.", "m": ["bold"]}, {"t": "text", "v": " These cookies help us see whether our appeals and advertising work, for example whether someone who saw a HiilBox advert went on to visit a Fundraiser or donate. They also let our advertising partners and social media sites show HiilBox Fundraisers to people who may be interested. Many Fundraisers are about health or religion. "}, {"t": "text", "v": "We do not use cookies to build advertising profiles based on the medical, religious or other sensitive Fundraisers you view or support.", "m": ["bold"]}]]}, {"kind": "h3", "id": "cookies-we-may-use", "title": "9.3 Cookies we may use"}, {"kind": "p", "content": [{"t": "text", "v": "The tables below list the cookies and similar tools we may use on the Platform. Because our providers sometimes update their own cookies, the exact names may change from time to time. We check the Platform regularly and update this list (section 16). The cookie settings panel on our website always shows the current list."}]}, {"kind": "h4", "id": "strictly-necessary", "title": "Strictly necessary"}, {"kind": "table", "headers": [[{"t": "text", "v": "Cookie or tool", "m": ["bold"]}], [{"t": "text", "v": "Set by", "m": ["bold"]}], [{"t": "text", "v": "What it does", "m": ["bold"]}], [{"t": "text", "v": "How long it lasts", "m": ["bold"]}]], "rows": [[[{"t": "text", "v": "Sign-in session"}], [{"t": "text", "v": "HiilBox"}], [{"t": "text", "v": "Keeps you signed in to your Account and protects your session from being taken over"}], [{"t": "text", "v": "Until you sign out or close your browser, or up to 30 days if you choose to stay signed in"}]], [[{"t": "text", "v": "Security and form protection"}], [{"t": "text", "v": "HiilBox"}], [{"t": "text", "v": "Protects our forms, including sign-in and checkout, from forged requests and automated abuse"}], [{"t": "text", "v": "Until you close your browser"}]], [[{"t": "text", "v": "Checkout progress"}], [{"t": "text", "v": "HiilBox"}], [{"t": "text", "v": "Remembers the Fundraiser, amount, currency and Tip you chose while you complete a Donation"}], [{"t": "text", "v": "Until you close your browser"}]], [[{"t": "text", "v": "Cookie choice record"}], [{"t": "text", "v": "HiilBox"}], [{"t": "text", "v": "Remembers which cookie categories you accepted or rejected, and when"}], [{"t": "text", "v": "12 months"}]], [[{"t": "text", "v": "Load balancing"}], [{"t": "text", "v": "HiilBox and Cloudflare"}], [{"t": "text", "v": "Sends your visit to an available server so that the Platform stays fast and online"}], [{"t": "text", "v": "Until you close your browser"}]], [[{"t": "text", "v": "Bot and attack protection (such as "}, {"t": "code", "v": "__cf_bm"}, {"t": "text", "v": ", "}, {"t": "code", "v": "cf_clearance"}, {"t": "text", "v": " and "}, {"t": "code", "v": "_cfuvid"}, {"t": "text", "v": ")"}], [{"t": "text", "v": "Cloudflare"}], [{"t": "text", "v": "Tells real visitors apart from bots and harmful traffic, and remembers that your browser has passed a security check"}], [{"t": "text", "v": "From the end of your visit up to 12 months"}]]]}, {"kind": "h4", "id": "preferences", "title": "Preferences"}, {"kind": "table", "headers": [[{"t": "text", "v": "Cookie or tool", "m": ["bold"]}], [{"t": "text", "v": "Set by", "m": ["bold"]}], [{"t": "text", "v": "What it does", "m": ["bold"]}], [{"t": "text", "v": "How long it lasts", "m": ["bold"]}]], "rows": [[[{"t": "text", "v": "Language"}], [{"t": "text", "v": "HiilBox"}], [{"t": "text", "v": "Remembers the language you chose"}], [{"t": "text", "v": "12 months"}]], [[{"t": "text", "v": "Currency and display"}], [{"t": "text", "v": "HiilBox"}], [{"t": "text", "v": "Remembers the currency you chose (USD or SLSH) and your display settings"}], [{"t": "text", "v": "12 months"}]], [[{"t": "text", "v": "Recently viewed"}], [{"t": "text", "v": "HiilBox"}], [{"t": "text", "v": "Remembers Fundraisers you recently looked at, so you can find them again"}], [{"t": "text", "v": "30 days"}]]]}, {"kind": "h4", "id": "analytics", "title": "Analytics"}, {"kind": "table", "headers": [[{"t": "text", "v": "Cookie or tool", "m": ["bold"]}], [{"t": "text", "v": "Set by", "m": ["bold"]}], [{"t": "text", "v": "What it does", "m": ["bold"]}], [{"t": "text", "v": "How long it lasts", "m": ["bold"]}]], "rows": [[[{"t": "text", "v": "Visit and page statistics"}], [{"t": "text", "v": "Our analytics tools"}], [{"t": "text", "v": "Counts visits, records which pages and Fundraisers are viewed, how visitors arrive and how long they stay"}], [{"t": "text", "v": "Up to 13 months"}]], [[{"t": "text", "v": "Performance and error reports"}], [{"t": "text", "v": "Our analytics tools"}], [{"t": "text", "v": "Records page speed and errors, so we can find and fix problems"}], [{"t": "text", "v": "Up to 13 months"}]], [[{"t": "text", "v": "Feature testing"}], [{"t": "text", "v": "HiilBox and our analytics tools"}], [{"t": "text", "v": "Shows different versions of a page or feature to different visitors, so we can see which works better"}], [{"t": "text", "v": "Up to 90 days"}]]]}, {"kind": "h4", "id": "marketing", "title": "Marketing"}, {"kind": "table", "headers": [[{"t": "text", "v": "Cookie or tool", "m": ["bold"]}], [{"t": "text", "v": "Set by", "m": ["bold"]}], [{"t": "text", "v": "What it does", "m": ["bold"]}], [{"t": "text", "v": "How long it lasts", "m": ["bold"]}]], "rows": [[[{"t": "text", "v": "Advertising measurement pixels"}], [{"t": "text", "v": "Our advertising tools and social media sites"}], [{"t": "text", "v": "Record whether a visit or Donation came from one of our adverts, so we can measure and improve our appeals"}], [{"t": "text", "v": "Up to 13 months"}]], [[{"t": "text", "v": "Audience and retargeting"}], [{"t": "text", "v": "Our advertising tools and social media sites"}], [{"t": "text", "v": "Let us show HiilBox Fundraisers to people who have visited HiilBox, on other websites and social media"}], [{"t": "text", "v": "Up to 13 months"}]], [[{"t": "text", "v": "Campaign tracking links"}], [{"t": "text", "v": "HiilBox"}], [{"t": "text", "v": "Record which email, message or social media post brought you to HiilBox"}], [{"t": "text", "v": "Up to 90 days"}]]]}, {"kind": "h3", "id": "payment-gateway-cookies", "title": "9.4 Payment Gateway cookies"}, {"kind": "p", "content": [{"t": "text", "v": "When you donate, you complete your payment with a Payment Gateway: SifaloPay for cards (including Visa, Mastercard, Apple Pay and Google Pay), or the mobile money gateway you choose. The Payment Gateway handles all of your payment information, such as your card number, mobile money number and PIN."}]}, {"kind": "table", "headers": [[{"t": "text", "v": "Payment method", "m": ["bold"]}], [{"t": "text", "v": "Who sets the cookies", "m": ["bold"]}], [{"t": "text", "v": "Whose policy applies", "m": ["bold"]}]], "rows": [[[{"t": "text", "v": "Mobile money"}], [{"t": "text", "v": "The mobile money gateway that processes your payment"}], [{"t": "text", "v": "That gateway’s privacy and cookie policies"}]], [[{"t": "text", "v": "Cards, Apple Pay and Google Pay"}], [{"t": "text", "v": "SifaloPay and, where your card needs extra checks, your card issuer, Apple or Google"}], [{"t": "text", "v": "Their privacy and cookie policies"}]]]}, {"kind": "p", "content": [{"t": "text", "v": "Payment Gateways may set their own strictly necessary cookies on their payment pages to secure your payment and prevent fraud. HiilBox does not control these cookies and cannot read them. We never receive or store your PIN, password, card number or security code. We receive only the result of your payment and its payment reference (section 4.2)."}]}, {"kind": "h3", "id": "your-cookie-choices-consent-and-browser-controls", "title": "9.5 Your cookie choices, consent and browser controls"}, {"kind": "list", "ordered": false, "items": [[{"t": "text", "v": "Your first visit.", "m": ["bold"]}, {"t": "text", "v": " When you first visit the Platform, our cookie banner asks for your choice (section 9.6). You can accept all cookies, reject all cookies except strictly necessary ones, or choose category by category. Rejecting is as easy as accepting: the “Reject all” button is on the first screen, next to “Accept all”, and looks the same."}], [{"t": "text", "v": "Nothing is switched on until you agree.", "m": ["bold"]}, {"t": "text", "v": " We do not set any preference, analytics or marketing cookie, or load any tool that needs your consent, until you have given it. This applies to every visitor, wherever you live. If you close the banner without choosing, we treat it as “Reject all”."}], [{"t": "text", "v": "Changing your mind.", "m": ["bold"]}, {"t": "text", "v": " You can change your choice at any time by clicking "}, {"t": "text", "v": "“Cookie settings”", "m": ["bold"]}, {"t": "text", "v": " at the bottom of every page, or in your Account settings. Turning a category off stops us from setting new cookies in it, and we delete the HiilBox cookies in that category from your browser where we can. Withdrawing your consent does not affect what we did before you withdrew it."}], [{"t": "text", "v": "How long we remember your choice.", "m": ["bold"]}, {"t": "text", "v": " We keep a record of your choice, the date you made it and the version of this Privacy Policy that applied, so that we can show what you agreed to. We ask you again after 12 months, or sooner if we start using a new kind of cookie or change how we use cookies in a way that needs your consent. If you clear your browser’s cookies or use a different browser or device, we will ask you again."}], [{"t": "text", "v": "Browser privacy signals (Global Privacy Control).", "m": ["bold"]}, {"t": "text", "v": " If your browser sends a Global Privacy Control (GPC) signal, we treat it as a choice to reject analytics and marketing cookies for that browser, and you do not need to do anything else."}], [{"t": "text", "v": "Your browser settings.", "m": ["bold"]}, {"t": "text", "v": " Most browsers let you see, block and delete cookies through their settings. You can also use your browser’s private or incognito mode. The “Help” section of your browser explains how. If you block all cookies, including strictly necessary ones, you will not be able to sign in or donate."}], [{"t": "text", "v": "Advertising on other websites and social media.", "m": ["bold"]}, {"t": "text", "v": " Social media sites and advertising networks let you control the adverts you see through your settings with them, and many offer an “opt out” of interest-based advertising. Using these settings does not stop you from seeing adverts; it means the adverts will be less related to your interests."}]]}, {"kind": "h3", "id": "our-cookie-banner-and-preference-settings", "title": "9.6 Our cookie banner and preference settings"}, {"kind": "p", "content": [{"t": "text", "v": "This section shows the wording we use in our cookie banner and in “Manage preferences”, so that you know exactly what you are being asked."}]}, {"kind": "h4", "id": "the-cookie-banner", "title": "The cookie banner"}, {"kind": "blockquote", "paragraphs": [[{"t": "text", "v": "We value your privacy", "m": ["bold"]}], [{"t": "text", "v": "HiilBox uses cookies that are needed to run our website securely. With your permission, we would also like to use preference, analytics and marketing cookies to remember your settings, understand how our website is used and measure our appeals. These stay off unless you choose “Accept all” or turn them on in “Manage preferences”. You can change your choice at any time through “Cookie settings” at the bottom of every page. Read our Privacy Policy to learn more."}], [{"t": "text", "v": "[ Accept all ] [ Reject all ] [ Manage preferences ]", "m": ["bold"]}]]}, {"kind": "p", "content": [{"t": "text", "v": "The three buttons are the same size and style. The banner does not block the page behind it, except where the law requires a choice before you continue."}]}, {"kind": "h4", "id": "manage-preferences", "title": "Manage preferences"}, {"kind": "blockquote", "paragraphs": [[{"t": "text", "v": "Manage your cookie preferences", "m": ["bold"]}], [{"t": "text", "v": "Choose which cookies you allow. Strictly necessary cookies are always on, because our website cannot work safely without them. All other categories are off until you turn them on. You can change your choice at any time through “Cookie settings”. See section 9 of our Privacy Policy for the full list of cookies."}], [{"t": "text", "v": "Strictly necessary", "m": ["bold"]}, {"t": "text", "v": " · "}, {"t": "text", "v": "Always on", "m": ["italic"]}, {"t": "br"}, {"t": "text", "v": " Keep you signed in, protect your Account and our checkout from fraud and attacks, keep our website running and remember your cookie choices."}], [{"t": "text", "v": "Preferences", "m": ["bold"]}, {"t": "text", "v": " · "}, {"t": "text", "v": "Off", "m": ["italic"]}, {"t": "text", "v": " ○"}, {"t": "br"}, {"t": "text", "v": " Remember your settings, such as your language and currency."}], [{"t": "text", "v": "Analytics", "m": ["bold"]}, {"t": "text", "v": " · "}, {"t": "text", "v": "Off", "m": ["italic"]}, {"t": "text", "v": " ○"}, {"t": "br"}, {"t": "text", "v": " Help us understand how people use our website, which pages work well and where errors happen, so we can improve it."}], [{"t": "text", "v": "Marketing", "m": ["bold"]}, {"t": "text", "v": " · "}, {"t": "text", "v": "Off", "m": ["italic"]}, {"t": "text", "v": " ○"}, {"t": "br"}, {"t": "text", "v": " Help us measure our appeals and advertising, and show relevant HiilBox Fundraisers on other websites and social media."}], [{"t": "text", "v": "[ Save my choices ] [ Accept all ] [ Reject all ]", "m": ["bold"]}]]}, {"kind": "p", "content": [{"t": "text", "v": "Each category except “Strictly necessary” has an on/off switch, and every switch starts in the “Off” position. “Save my choices” saves exactly the switches you set."}]}, {"kind": "h3", "id": "personal-data-collected-through-cookies", "title": "9.7 Personal data collected through cookies"}, {"kind": "p", "content": [{"t": "text", "v": "Some cookies collect personal data, such as your IP address, approximate location (city or country), device and browser type, and the pages you view. Sections 4.3, 5, 7, 12, 13 and 14 explain how we use this information, who we share it with, how we protect international transfers, how long we keep it and your rights."}]}, {"kind": "p", "content": [{"t": "text", "v": "Our lawful reasons for processing personal data collected through cookies are:"}]}, {"kind": "list", "ordered": false, "items": [[{"t": "text", "v": "for strictly necessary cookies:", "m": ["bold"]}, {"t": "text", "v": " to perform our agreement with you (our Terms), to meet our legal duties, and our legitimate interest in keeping the Platform secure; and"}], [{"t": "text", "v": "for preference, analytics and marketing cookies:", "m": ["bold"]}, {"t": "text", "v": " your consent, which you can withdraw at any time (section 9.5)."}]]}]},
    {"id": "children", "number": "10", "title": "Children", "fullTitle": "10. Children", "subheadings": [], "blocks": [{"kind": "p", "content": [{"t": "text", "v": "Children cannot use HiilBox.", "m": ["bold"]}, {"t": "text", "v": " You must be at least 18 years old to create an Account, start a Fundraiser, donate or receive a payout (Terms 4.3). We do not knowingly collect personal data from anyone under 18, we do not knowingly use analytics or marketing cookies to collect information about children, and we do not target our advertising at children. If we learn that a child has given us their data, we delete it, unless the law requires us to keep it. If you think a child has given us their data, please tell us at "}, {"t": "link", "v": "support@hiilbox.com", "href": "mailto:support@hiilbox.com"}, {"t": "text", "v": "."}]}, {"kind": "p", "content": [{"t": "text", "v": "Fundraisers that help children.", "m": ["bold"]}, {"t": "text", "v": " A Fundraiser can help a child, for example to pay for medical care or school fees, but it must be run by the child’s parent, legal guardian, other lawful representative or a verified Organization caring for them (Terms 6.1(d))."}]}, {"kind": "p", "content": [{"t": "text", "v": "Protecting children’s photos and information.", "m": ["bold"]}, {"t": "text", "v": " A child’s photo or story gets the same protection as an adult’s under this Privacy Policy, plus these extra safeguards:"}]}, {"kind": "list", "ordered": true, "items": [[{"t": "text", "v": "The Organizer must have the consent of the child’s parent or legal guardian before posting any photo or information about the child, and must be able to show it if we ask;"}], [{"t": "text", "v": "Please share only what is needed to explain the need. Do not publish the child’s full name, school, home address, exact location or detailed health records;"}], [{"t": "text", "v": "Please choose respectful photos that protect the child’s dignity, and avoid photos that show the child in distress without good reason;"}], [{"t": "text", "v": "We may ask for proof of consent, ask you to change or remove a photo or detail, or remove it ourselves, if we think it puts the child at risk;"}], [{"t": "text", "v": "A parent or guardian can ask us at any time to remove a child’s photo or information, and we will act on that request quickly;"}], [{"t": "text", "v": "We do not use children’s photos or stories in our own marketing or social media without the specific written consent of the parent or guardian;"}], [{"t": "text", "v": "Where our systems allow, we remove location data from photos when they are uploaded."}]]}]},
    {"id": "how-we-protect-your-information", "number": "11", "title": "How We Protect Your Information", "fullTitle": "11. How We Protect Your Information", "subheadings": [], "blocks": [{"kind": "p", "content": [{"t": "text", "v": "We use technical and organizational measures to protect your personal data from loss, misuse and unauthorized access. They include:"}]}, {"kind": "list", "ordered": false, "items": [[{"t": "text", "v": "Encryption:", "m": ["bold"]}, {"t": "text", "v": " we encrypt data sent between your device and the Platform, and we store passwords in encrypted form;"}], [{"t": "text", "v": "Protection from attacks:", "m": ["bold"]}, {"t": "text", "v": " our hosting and content delivery provider protects the Platform against attacks and harmful traffic;"}], [{"t": "text", "v": "Limited access:", "m": ["bold"]}, {"t": "text", "v": " only staff who need personal data for their job can access it. Identity documents and compliance records are kept separate from public Fundraiser information, and access to them is limited and logged;"}], [{"t": "text", "v": "Strong log-in controls:", "m": ["bold"]}, {"t": "text", "v": " we protect staff access with multi-factor authentication, and we use one-time codes to protect your Account and Payout Account changes;"}], [{"t": "text", "v": "Secure identity checks:", "m": ["bold"]}, {"t": "text", "v": " we connect to the national identity system only through a secure, encrypted connection;"}], [{"t": "text", "v": "No payment data on our systems:", "m": ["bold"]}, {"t": "text", "v": " your Payment Gateway handles all of your payment information. We never receive or store mobile money numbers used for payment, PINs, card numbers or security codes;"}], [{"t": "text", "v": "Trained staff:", "m": ["bold"]}, {"t": "text", "v": " our staff are trained in data protection and confidentiality, and must keep personal data confidential."}]]}, {"kind": "p", "content": [{"t": "text", "v": "No system is completely secure. If a personal data breach occurs, we will notify the relevant data protection authorities where required by law (including within 72 hours where applicable), and if the breach is likely to put your rights at risk, we will tell you without undue delay and explain what happened and what you can do. You can help by using a strong password, keeping your one-time codes private and telling us straight away if you think someone has used your Account."}]}]},
    {"id": "how-long-we-keep-your-information", "number": "12", "title": "How Long We Keep Your Information", "fullTitle": "12. How Long We Keep Your Information", "subheadings": [], "blocks": [{"kind": "p", "content": [{"t": "text", "v": "We keep personal data only for as long as we need it for the purposes in this Privacy Policy or as the law requires. After that, we securely delete it or make it anonymous."}]}, {"kind": "table", "headers": [[{"t": "text", "v": "Type of information", "m": ["bold"]}], [{"t": "text", "v": "How long we keep it", "m": ["bold"]}]], "rows": [[[{"t": "text", "v": "Identity and verification records, Fundraiser and Organization records, Donation, payout, refund and chargeback records, and screening results"}], [{"t": "text", "v": "At least "}, {"t": "text", "v": "5 years", "m": ["bold"]}, {"t": "text", "v": " after your relationship with us ends or the payment is completed, as anti-money laundering law requires, even if you close your Account"}]], [[{"t": "text", "v": "Investigation records and reports to Authorities"}], [{"t": "text", "v": "At least "}, {"t": "text", "v": "5 years", "m": ["bold"]}, {"t": "text", "v": " after the case is closed, or longer if a legal hold applies"}]], [[{"t": "text", "v": "Your Account profile and settings"}], [{"t": "text", "v": "While your Account is open. When you close it, we delete what is not covered by the 5-year records above"}]], [[{"t": "text", "v": "Public Fundraiser pages"}], [{"t": "text", "v": "Closed Fundraisers stay public on the Platform until the Organizer asks us to remove them. When we remove a page, we keep its records for 5 years as above"}]], [[{"t": "text", "v": "Marketing contacts and preferences, and other information not covered by anti-money laundering law"}], [{"t": "text", "v": "We delete them after "}, {"t": "text", "v": "2 years", "m": ["bold"]}, {"t": "text", "v": " without any activity from you, or sooner if you ask us to"}]], [[{"t": "text", "v": "Customer support messages"}], [{"t": "text", "v": "Up to 2 years after the matter is closed, unless they form part of the 5-year records above"}]], [[{"t": "text", "v": "Security logs, analytics data and cookies"}], [{"t": "text", "v": "Security logs and analytics data: usually no more than 2 years. Cookie choice records: 12 months. Cookies themselves last for the periods listed in section 9 (from the end of your session up to 13 months)"}]]]}, {"kind": "p", "content": [{"t": "text", "v": "We may keep information for longer if it is needed for an open investigation, dispute, audit or legal claim, or if an Authority requires it. A request to delete your data does not override these legal duties (section 14.4)."}]}]},
    {"id": "international-transfers", "number": "13", "title": "International Transfers", "fullTitle": "13. International Transfers", "subheadings": [], "blocks": [{"kind": "p", "content": [{"t": "text", "v": "HiilBox is based in Hargeisa, and our users live all over the world. To run the Platform, your personal data—including information collected through cookies by our hosting, security, analytics and marketing providers—may be stored or processed in countries other than the one where you live, for example on the global network of our hosting and content delivery provider. Those countries may have different data protection laws from yours."}]}, {"kind": "p", "content": [{"t": "text", "v": "Wherever your data is processed, we protect it as this Privacy Policy describes. We choose service providers that offer strong security, and we require them by contract to protect your data. Where the law of your country requires it, such as the EU GDPR, UK GDPR or other applicable cross-border transfer rules, we use recognized safeguards for international transfers, such as standard contractual clauses, and you can ask us for more information about them."}]}]},
    {"id": "your-privacy-rights", "number": "14", "title": "Your Privacy Rights", "fullTitle": "14. Your Privacy Rights", "subheadings": [{"id": "your-rights", "title": "14.1 Your rights"}, {"id": "do-not-sell-or-share-and-do-not-track", "title": "14.2 Do Not Sell or Share and Do Not Track"}, {"id": "how-to-make-a-request", "title": "14.3 How to make a request"}, {"id": "limits-on-these-rights", "title": "14.4 Limits on these rights"}], "blocks": [{"kind": "h3", "id": "your-rights", "title": "14.1 Your rights"}, {"kind": "p", "content": [{"t": "text", "v": "Wherever you live, we respect the following rights. Some laws, such as the EU GDPR, UK GDPR and US state privacy laws, give you these rights by law, and we offer them to all our users:"}]}, {"kind": "list", "ordered": false, "items": [[{"t": "text", "v": "Access:", "m": ["bold"]}, {"t": "text", "v": " ask for a copy of the personal data we hold about you and information about how we use it;"}], [{"t": "text", "v": "Correction:", "m": ["bold"]}, {"t": "text", "v": " ask us to correct information that is wrong or incomplete. You can also update much of your information yourself in your Account settings;"}], [{"t": "text", "v": "Deletion:", "m": ["bold"]}, {"t": "text", "v": " ask us to delete your personal data, subject to the limits in section 14.4;"}], [{"t": "text", "v": "Restriction:", "m": ["bold"]}, {"t": "text", "v": " ask us to limit how we use your data, for example while we check a correction you asked for;"}], [{"t": "text", "v": "Objection:", "m": ["bold"]}, {"t": "text", "v": " object to our use of your data for our legitimate interests, and to direct marketing at any time;"}], [{"t": "text", "v": "Portability:", "m": ["bold"]}, {"t": "text", "v": " ask for a copy of data you gave us in a common, machine-readable format, or ask us to send it to another organization where that is possible;"}], [{"t": "text", "v": "Withdraw consent:", "m": ["bold"]}, {"t": "text", "v": " where we rely on your consent, such as for marketing or preference, analytics and marketing cookies, withdraw it at any time. This does not affect what we did before you withdrew it;"}], [{"t": "text", "v": "Human review:", "m": ["bold"]}, {"t": "text", "v": " ask for a person to review a decision that affects you (section 6);"}], [{"t": "text", "v": "No discrimination:", "m": ["bold"]}, {"t": "text", "v": " we will never penalize you or treat you unfairly for exercising any of your privacy rights;"}], [{"t": "text", "v": "Complain:", "m": ["bold"]}, {"t": "text", "v": " you have the right to complain directly to us at "}, {"t": "link", "v": "support@hiilbox.com", "href": "mailto:support@hiilbox.com"}, {"t": "text", "v": ", and we will acknowledge your complaint within 30 days and work to resolve it promptly. If the law of your country allows it, you also have the right to complain to your national data protection authority (such as the Information Commission in the UK or your local supervisory authority in the EEA)."}]]}, {"kind": "h3", "id": "do-not-sell-or-share-and-do-not-track", "title": "14.2 Do Not Sell or Share and Do Not Track"}, {"kind": "p", "content": [{"t": "text", "v": "We do not sell personal data", "m": ["bold"]}, {"t": "text", "v": "—including personal data collected through cookies—and we do not share it for other companies’ own cross-context advertising. Some browsers offer a “Do Not Track” setting. Because there is no common technical standard for “Do Not Track”, we rely on the choices you make in our cookie banner and on the "}, {"t": "text", "v": "Global Privacy Control (GPC)", "m": ["bold"]}, {"t": "text", "v": " signal (section 9.5), which we honor automatically."}]}, {"kind": "h3", "id": "how-to-make-a-request", "title": "14.3 How to make a request"}, {"kind": "p", "content": [{"t": "text", "v": "Email "}, {"t": "link", "v": "support@hiilbox.com", "href": "mailto:support@hiilbox.com"}, {"t": "text", "v": " with “Privacy request” (or “Privacy complaint”) in the subject line, and tell us which right you want to use. To protect you, we will check your identity before we act, usually through the email address or phone number on your Account. If someone makes a request for you, we will ask for proof that you authorized them."}]}, {"kind": "p", "content": [{"t": "text", "v": "We will reply "}, {"t": "text", "v": "within 30 days", "m": ["bold"]}, {"t": "text", "v": " of receiving your request. Where permitted by law, this 30-day period may pause while we wait for you to verify your identity or clarify the scope of a broad request. If your request is complex, or you have made several requests, we may need up to two more months; if so, we will tell you within the first 30 days and explain why. We do not charge for requests, unless a request is clearly unfounded or excessive, in which case we may charge a reasonable fee or decline it and tell you why."}]}, {"kind": "h3", "id": "limits-on-these-rights", "title": "14.4 Limits on these rights"}, {"kind": "p", "content": [{"t": "text", "v": "Sometimes we cannot do everything you ask, and we will tell you why where the law allows. In particular:"}]}, {"kind": "list", "ordered": false, "items": [[{"t": "text", "v": "We must keep certain records.", "m": ["bold"]}, {"t": "text", "v": " We cannot delete identity, Fundraiser, Donation and payout records before the end of the 5-year period that anti-money laundering law requires (section 12);"}], [{"t": "text", "v": "We cannot reveal some information.", "m": ["bold"]}, {"t": "text", "v": " The law forbids us from disclosing whether a suspicious activity report has been made or an investigation is under way (section 6);"}], [{"t": "text", "v": "Other people’s rights.", "m": ["bold"]}, {"t": "text", "v": " We cannot give you information that would reveal personal data about someone else, such as the name of a Donor who chose to hide it;"}], [{"t": "text", "v": "Public content.", "m": ["bold"]}, {"t": "text", "v": " If you ask us to delete a Fundraiser you started, we will remove it from the Platform, but we cannot remove copies that others have already shared outside HiilBox."}]]}]},
    {"id": "links-to-other-websites-and-services", "number": "15", "title": "Links to Other Websites and Services", "fullTitle": "15. Links to Other Websites and Services", "subheadings": [], "blocks": [{"kind": "p", "content": [{"t": "text", "v": "The Platform contains links to websites and services that we do not run, such as Payment Gateways, social media sites where Fundraisers are shared, and videos hosted on other platforms. When you use them, their own terms, privacy policies and cookie policies apply, not this Privacy Policy. Please read them before you share your information."}]}]},
    {"id": "changes-to-this-privacy-policy", "number": "16", "title": "Changes to this Privacy Policy", "fullTitle": "16. Changes to this Privacy Policy", "subheadings": [], "blocks": [{"kind": "p", "content": [{"t": "text", "v": "We review our privacy practices and the cookies on our Platform regularly, and we may update this Privacy Policy when the law, the Platform, our cookies or our services change. We will publish the new version with its effective date."}]}, {"kind": "p", "content": [{"t": "text", "v": "If a change means we need your consent for something new—such as a new category of cookies or a new use of your data—we will ask you again (including through our cookie banner) before it takes effect. For other important changes, we will tell you on the Platform or by email, SMS or in-app message at least 30 days before they take effect, unless the law requires a change sooner."}]}]},
    {"id": "contact-us", "number": "17", "title": "Contact Us", "fullTitle": "17. Contact Us", "subheadings": [], "blocks": [{"kind": "p", "content": [{"t": "text", "v": "If you have a question, concern or complaint about this Privacy Policy, how we handle personal data or how we use cookies, or if you want to use one of your rights, please contact us:"}]}, {"kind": "p", "content": [{"t": "text", "v": "HiilBox LTD", "m": ["bold"]}, {"t": "br"}, {"t": "text", "v": " Email: "}, {"t": "link", "v": "support@hiilbox.com", "href": "mailto:support@hiilbox.com"}, {"t": "br"}, {"t": "text", "v": " Website: hiilbox.com"}]}, {"kind": "p", "content": [{"t": "text", "v": "We aim to answer general privacy questions within a few working days, and to handle privacy requests and complaints within the timeframes in sections 14.1 and 14.3."}]}, {"kind": "p", "content": [{"t": "text", "v": "Thank you for trusting HiilBox to help others.", "m": ["italic"]}]}]}
  ]
} as unknown) as LegalDocumentData;

function renderMarkedText(text: string, marks?: InlineMark[]): React.ReactNode {
  let node: React.ReactNode = text;
  if (!marks || marks.length === 0) return node;
  if (marks.includes("italic")) {
    node = <em className="italic text-[#475569] dark:text-gray-300">{node}</em>;
  }
  if (marks.includes("bold")) {
    node = (
      <strong className="font-bold text-[#111c2d] dark:text-white">
        {node}
      </strong>
    );
  }
  return node;
}

function renderButtonPreviewText(text: string, marks?: InlineMark[]): React.ReactNode {
  const pillRegex = /(\[\s*(?:Accept all|Reject all|Manage preferences|Save my choices)\s*\])/g;
  if (!pillRegex.test(text)) {
    return renderMarkedText(text, marks);
  }
  const parts = text.split(pillRegex);
  return parts.map((part, idx) => {
    if (/^\[\s*(?:Accept all|Reject all|Manage preferences|Save my choices)\s*\]$/.test(part)) {
      const label = part.replace(/^\[|\]$/g, "").trim();
      return (
        <span
          key={idx}
          className="mx-1 my-0.5 inline-flex items-center rounded-lg border border-[#01A14B]/35 bg-white dark:bg-dark px-3 py-1 text-xs font-bold text-[#16324F] dark:text-emerald-300 shadow-xs"
        >
          {label}
        </span>
      );
    }
    return <React.Fragment key={idx}>{renderMarkedText(part, marks)}</React.Fragment>;
  });
}

function InlineRenderer({
  tokens,
  inBlockquote = false,
}: {
  tokens: InlineToken[];
  inBlockquote?: boolean;
}) {
  return (
    <>
      {tokens.map((tok, idx) => {
        if (tok.t === "br") {
          return <br key={idx} />;
        }
        if (tok.t === "code") {
          return (
            <code
              key={idx}
              className="rounded-md border border-gray-200/80 dark:border-gray-700 bg-gray-100/90 dark:bg-gray-800 px-1.5 py-0.5 font-mono text-[13px] font-semibold text-[#16324F] dark:text-emerald-300"
            >
              {tok.v}
            </code>
          );
        }
        if (tok.t === "link") {
          const isInternal = tok.href.startsWith("/") || tok.href.startsWith("#");
          const linkClasses =
            "font-semibold text-[#01A14B] underline decoration-[#01A14B]/35 underline-offset-4 transition-colors hover:text-[#018b41] hover:decoration-[#018b41] dark:text-[#34D399] dark:hover:text-emerald-300";
          const inner = renderMarkedText(tok.v, tok.m);
          if (isInternal) {
            return (
              <Link key={idx} href={tok.href} className={linkClasses}>
                {inner}
              </Link>
            );
          }
          return (
            <a key={idx} href={tok.href} className={linkClasses}>
              {inner}
            </a>
          );
        }
        return (
          <React.Fragment key={idx}>
            {inBlockquote
              ? renderButtonPreviewText(tok.v, tok.m)
              : renderMarkedText(tok.v, tok.m)}
          </React.Fragment>
        );
      })}
    </>
  );
}

export default function PrivacyPolicyPage() {
  const sections = DOCUMENT_DATA.sections;
  const [activeSectionId, setActiveSectionId] = useState<string>(
    sections[0]?.id ?? ""
  );
  const [activeSubId, setActiveSubId] = useState<string>("");
  const [expandedSections, setExpandedSections] = useState<
    Record<string, boolean>
  >({});
  const [searchQuery, setSearchQuery] = useState("");
  const [scrollProgress, setScrollProgress] = useState(0);
  const [showFloatingToc, setShowFloatingToc] = useState(false);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);

  const desktopTocListRef = useRef<HTMLDivElement | null>(null);
  const desktopItemRefs = useRef<Record<string, HTMLElement | null>>({});
  const mobileSheetListRef = useRef<HTMLDivElement | null>(null);
  const mobileItemRefs = useRef<Record<string, HTMLElement | null>>({});
  const articleRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Build ordered flat list of tracked heading IDs for scroll-spy
  const trackedHeadings = useMemo(() => {
    const list: Array<{ id: string; parentId: string; isSub: boolean }> = [];
    for (const sec of sections) {
      list.push({ id: sec.id, parentId: sec.id, isSub: false });
      for (const sub of sec.subheadings) {
        list.push({ id: sub.id, parentId: sec.id, isSub: true });
      }
    }
    return list;
  }, [sections]);

  // Smooth scroll-spy + reading progress bar
  useEffect(() => {
    let ticking = false;

    const updateOnScroll = () => {
      ticking = false;
      const scrollY = window.scrollY;
      setShowFloatingToc(scrollY > 340);

      // Compute reading progress across the main legal document column
      const articleEl = articleRef.current;
      if (articleEl) {
        const rect = articleEl.getBoundingClientRect();
        const articleTop = scrollY + rect.top;
        const totalReadable = Math.max(
          1,
          articleEl.offsetHeight - window.innerHeight * 0.55
        );
        const pct = Math.min(
          100,
          Math.max(0, Math.round(((scrollY - articleTop + 120) / totalReadable) * 100))
        );
        setScrollProgress(pct);
      }

      // Determine active section & subsection with header offset
      const spyOffset = 150;
      let currentParent = sections[0]?.id ?? "";
      let currentSub = "";

      for (const item of trackedHeadings) {
        const el = document.getElementById(item.id);
        if (!el) continue;
        const top = el.getBoundingClientRect().top;
        if (top <= spyOffset) {
          currentParent = item.parentId;
          currentSub = item.isSub ? item.id : "";
        } else {
          break;
        }
      }

      setActiveSectionId((prev) =>
        prev === currentParent ? prev : currentParent
      );
      setActiveSubId((prev) => (prev === currentSub ? prev : currentSub));
    };

    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(updateOnScroll);
      }
    };

    updateOnScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [sections, trackedHeadings]);

  // Keep active TOC item centered inside Desktop sticky sidebar without scrolling window
  useEffect(() => {
    const container = desktopTocListRef.current;
    const targetKey = activeSubId || activeSectionId;
    const activeEl = desktopItemRefs.current[targetKey] || desktopItemRefs.current[activeSectionId];
    if (!container || !activeEl) return;

    const cRect = container.getBoundingClientRect();
    const eRect = activeEl.getBoundingClientRect();
    const relativeTop = eRect.top - cRect.top + container.scrollTop;
    const desiredScroll =
      relativeTop - container.clientHeight / 2 + activeEl.offsetHeight / 2;

    if (
      eRect.top < cRect.top + 36 ||
      eRect.bottom > cRect.bottom - 36
    ) {
      container.scrollTo({
        top: Math.max(0, desiredScroll),
        behavior: "smooth",
      });
    }
  }, [activeSectionId, activeSubId]);

  // Auto-scroll Mobile Bottom Sheet to active section when opened & lock background scroll
  useEffect(() => {
    if (!mobileSheetOpen) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const timer = window.setTimeout(() => {
      const container = mobileSheetListRef.current;
      const activeEl = mobileItemRefs.current[activeSectionId];
      if (container && activeEl) {
        const target =
          activeEl.offsetTop -
          container.clientHeight / 2 +
          activeEl.offsetHeight / 2;
        container.scrollTo({ top: Math.max(0, target), behavior: "smooth" });
      }
    }, 60);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileSheetOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.clearTimeout(timer);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileSheetOpen, activeSectionId]);

  const jumpToHeading = useCallback((id: string, parentId?: string) => {
    setMobileSheetOpen(false);
    if (parentId) {
      setActiveSectionId(parentId);
      setActiveSubId(id === parentId ? "" : id);
    }

    const el = document.getElementById(id);
    if (!el) return;

    const headerOffset = window.innerWidth < 1024 ? 124 : 96;
    const elementPosition = el.getBoundingClientRect().top + window.scrollY;
    window.history.replaceState(null, "", `#${id}`);
    window.scrollTo({
      top: Math.max(0, elementPosition - headerOffset),
      behavior: "smooth",
    });
  }, []);

  const copyAnchorLink = useCallback((id: string) => {
    if (typeof window === "undefined") return;
    const url = `${window.location.origin}${window.location.pathname}#${id}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    window.history.replaceState(null, "", `#${id}`);
    setCopiedId(id);
    window.setTimeout(() => {
      setCopiedId((current) => (current === id ? null : current));
    }, 1800);
  }, []);

  const toggleExpandSection = useCallback((secId: string) => {
    setExpandedSections((prev) => ({
      ...prev,
      [secId]: !(prev[secId] ?? secId === activeSectionId),
    }));
  }, [activeSectionId]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredSections = useMemo(() => {
    if (!normalizedQuery) return sections;
    return sections.filter((sec) => {
      if (sec.fullTitle.toLowerCase().includes(normalizedQuery)) return true;
      return sec.subheadings.some((sub) =>
        sub.title.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [sections, normalizedQuery]);

  const activeSectionIndex = useMemo(() => {
    const idx = sections.findIndex((s) => s.id === activeSectionId);
    return idx >= 0 ? idx : 0;
  }, [sections, activeSectionId]);

  const activeSection = sections[activeSectionIndex] ?? sections[0];

  // SVG Circular Progress Math for Mobile Floating Thumb Pill
  const ringSize = 22;
  const ringStroke = 2.5;
  const ringRadius = (ringSize - ringStroke) / 2;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashoffset =
    ringCircumference - (scrollProgress / 100) * ringCircumference;

  // Portaled Mobile Searchable Bottom Sheet Drawer
  const mobileBottomSheet =
    mobileSheetOpen && mounted ? (
      <div className="fixed inset-0 z-[1000] flex flex-col justify-end lg:hidden">
        {/* Frosted Backdrop */}
        <div
          className="fixed inset-0 bg-black/50 backdrop-blur-[2px] transition-opacity"
          onClick={() => setMobileSheetOpen(false)}
          aria-hidden="true"
        />

        {/* Thumb-Zone Bottom Sheet Panel */}
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Table of contents"
          style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
          className="relative z-10 flex max-h-[82svh] w-full flex-col overflow-hidden rounded-t-[28px] border-t border-gray-200/80 dark:border-gray-800 bg-white dark:bg-darkgray shadow-[0_-18px_50px_rgba(0,0,0,0.28)] animate-in slide-in-from-bottom duration-200"
        >
          {/* Drag Handle Indicator */}
          <div className="flex justify-center pt-3 pb-1">
            <span className="h-1.5 w-11 rounded-full bg-gray-300 dark:bg-gray-700" />
          </div>

          {/* Sheet Header */}
          <div className="flex items-center justify-between gap-3 px-5 pt-2 pb-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-base font-extrabold text-[#111c2d] dark:text-white">
                  On this page
                </span>
                <span className="rounded-full bg-[#01A14B]/12 px-2.5 py-0.5 text-xs font-bold text-[#018b41] dark:text-[#34D399]">
                  {scrollProgress}% read
                </span>
              </div>
              <p className="mt-0.5 truncate text-xs text-[#5a6a85] dark:text-gray-400">
                {DOCUMENT_DATA.title} · {sections.length} sections
              </p>
            </div>

            <button
              type="button"
              onClick={() => setMobileSheetOpen(false)}
              aria-label="Close table of contents"
              className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-gray-100 text-gray-600 transition-colors hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-300"
            >
              <Icon icon="tabler:x" className="h-5 w-5" />
            </button>
          </div>

          {/* Search / Filter Input (16px inline font-size prevents iPhone Safari & Chrome focus zoom) */}
          <div className="px-5 pb-3">
            <div className="relative flex items-center">
              <Icon
                icon="solar:magnifer-linear"
                className="pointer-events-none absolute left-3.5 h-4 w-4 text-gray-400"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter sections or topics..."
                style={{ fontSize: "16px" }}
                className="h-11 w-full rounded-xl border border-gray-200 dark:border-gray-700 bg-[#F6FAF7] dark:bg-dark pl-10 pr-9 text-[#111c2d] dark:text-white placeholder:text-gray-400 outline-none transition focus:border-[#01A14B] focus:bg-white dark:focus:bg-dark focus:ring-1 focus:ring-[#01A14B]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear filter"
                  className="absolute right-2.5 flex h-7 w-7 items-center justify-center rounded-full text-gray-400 hover:text-gray-700 dark:hover:text-white"
                >
                  <Icon icon="solar:close-circle-bold" className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          {/* Live Progress Bar */}
          <div className="h-1 w-full bg-gray-100 dark:bg-gray-800">
            <div
              className="h-full bg-[#01A14B] transition-all duration-200"
              style={{ width: `${scrollProgress}%` }}
            />
          </div>

          {/* Scrollable Sections List (44px+ Ergonomic Touch Targets) */}
          <div
            ref={mobileSheetListRef}
            className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-4 py-3"
          >
            {filteredSections.length === 0 ? (
              <div className="py-10 text-center text-sm text-gray-500 dark:text-gray-400">
                No matching sections found for &ldquo;{searchQuery}&rdquo;.
              </div>
            ) : (
              <ul className="space-y-1">
                {filteredSections.map((sec) => {
                  const secIdx = sections.findIndex((s) => s.id === sec.id);
                  const isActive = sec.id === activeSectionId;
                  const isPassed = secIdx < activeSectionIndex;
                  const showSubs =
                    sec.subheadings.length > 0 &&
                    (Boolean(normalizedQuery) ||
                      (expandedSections[sec.id] ?? isActive));

                  return (
                    <li
                      key={sec.id}
                      ref={(el) => {
                        mobileItemRefs.current[sec.id] = el;
                      }}
                    >
                      <div
                        className={`flex min-h-[46px] items-center justify-between gap-2 rounded-xl px-3 py-2 transition-colors ${
                          isActive
                            ? "bg-[#01A14B]/12 text-[#018b41] dark:bg-[#01A14B]/20 dark:text-[#34D399]"
                            : "text-[#16324F] hover:bg-gray-100/80 dark:text-gray-200 dark:hover:bg-white/5"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => jumpToHeading(sec.id, sec.id)}
                          className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
                        >
                          <span
                            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold transition-colors ${
                              isActive
                                ? "bg-[#01A14B] text-white shadow-xs"
                                : isPassed
                                  ? "bg-[#E6F6ED] text-[#018b41] dark:bg-[#01A14B]/20 dark:text-[#34D399]"
                                  : "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400"
                            }`}
                          >
                            {sec.number ? (
                              sec.number
                            ) : (
                              <Icon
                                icon="solar:hand-heart-bold"
                                className="h-3.5 w-3.5"
                              />
                            )}
                          </span>
                          <span
                            className={`text-sm leading-snug ${
                              isActive ? "font-extrabold" : "font-semibold"
                            }`}
                          >
                            {sec.title}
                          </span>
                        </button>

                        {sec.subheadings.length > 0 && (
                          <button
                            type="button"
                            onClick={() => toggleExpandSection(sec.id)}
                            aria-label={`Toggle subsections for ${sec.title}`}
                            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-gray-400 hover:bg-black/5 dark:hover:bg-white/10"
                          >
                            <Icon
                              icon="solar:alt-arrow-down-linear"
                              className={`h-4 w-4 transition-transform duration-200 ${
                                showSubs ? "rotate-180 text-[#01A14B]" : ""
                              }`}
                            />
                          </button>
                        )}
                      </div>

                      {showSubs && (
                        <ul className="mt-1 mb-2 ml-6 space-y-0.5 border-l-2 border-[#01A14B]/25 pl-3">
                          {sec.subheadings
                            .filter(
                              (sub) =>
                                !normalizedQuery ||
                                sec.fullTitle
                                  .toLowerCase()
                                  .includes(normalizedQuery) ||
                                sub.title.toLowerCase().includes(normalizedQuery)
                            )
                            .map((sub) => {
                              const isSubActive = activeSubId === sub.id;
                              return (
                                <li key={sub.id}>
                                  <button
                                    type="button"
                                    onClick={() => jumpToHeading(sub.id, sec.id)}
                                    className={`flex min-h-[42px] w-full cursor-pointer items-center rounded-lg px-2.5 py-1.5 text-left text-[13px] leading-snug transition-colors ${
                                      isSubActive
                                        ? "bg-[#01A14B]/10 font-bold text-[#018b41] dark:text-[#34D399]"
                                        : "font-medium text-[#5a6a85] hover:text-[#111c2d] dark:text-gray-400 dark:hover:text-white"
                                    }`}
                                  >
                                    {sub.title}
                                  </button>
                                </li>
                              );
                            })}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Sheet Quick Actions Footer */}
          <div className="flex items-center justify-between gap-3 border-t border-gray-100 dark:border-gray-800 bg-gray-50/80 dark:bg-dark/60 px-5 py-3">
            <button
              type="button"
              onClick={() => {
                setMobileSheetOpen(false);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-xl px-3 text-xs font-bold text-[#16324F] hover:bg-gray-200/60 dark:text-gray-200 dark:hover:bg-white/10"
            >
              <Icon icon="solar:arrow-up-linear" className="h-4 w-4" />
              Back to top
            </button>

            <Link
              href={PAGE_CONFIG.companionHref}
              onClick={() => setMobileSheetOpen(false)}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#01A14B]/12 px-3.5 text-xs font-bold text-[#018b41] dark:text-[#34D399]"
            >
              {PAGE_CONFIG.companionLabel}
              <Icon icon="solar:arrow-right-linear" className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </div>
    ) : null;

  return (
    <ThemeShell>
      <style>{`
        @media print {
          .hiilbox-no-print {
            display: none !important;
          }
          main {
            background: #ffffff !important;
          }
        }
      `}</style>

      <main className="min-h-screen w-full max-w-full overflow-x-clip bg-[#F6FAF7] dark:bg-dark transition-colors duration-300">
        {/* ================= BRANDED HERO HEADER ================= */}
        <section className="relative overflow-hidden bg-gradient-to-br from-[#022A15] via-[#044A25] to-[#021f12] text-white">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-32 left-1/4 h-[420px] w-[420px] rounded-full bg-[#01A14B]/25 blur-[120px]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-24 right-10 h-[320px] w-[320px] rounded-full bg-[#12C48B]/15 blur-[100px]"
          />

          <div className="relative z-10 mx-auto max-w-[1218px] px-4 sm:px-6 pt-6 pb-10 sm:pt-8 sm:pb-14">
            {/* Top Bar: Back Link + Legal Document Switcher */}
            <div className="hiilbox-no-print flex flex-wrap items-center justify-between gap-3">
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-white/90 backdrop-blur-md transition-colors hover:bg-white/20 hover:text-white"
              >
                <Icon icon="solar:arrow-left-linear" className="h-4 w-4" />
                Back to Home
              </Link>

              {/* Cross-Document Switcher Tabs */}
              <div className="inline-flex items-center rounded-full border border-white/15 bg-black/25 p-1 backdrop-blur-md">
                <Link
                  href="/terms-and-conditions"
                  className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition-all ${
                    PAGE_CONFIG.docType === "terms"
                      ? "bg-[#01A14B] text-white shadow-xs"
                      : "text-white/75 hover:text-white"
                  }`}
                >
                  Terms of Service
                </Link>
                <Link
                  href="/privacy-policy"
                  className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition-all ${
                    PAGE_CONFIG.docType === "privacy"
                      ? "bg-[#01A14B] text-white shadow-xs"
                      : "text-white/75 hover:text-white"
                  }`}
                >
                  Privacy &amp; Cookies
                </Link>
              </div>
            </div>

            {/* Title & Metadata */}
            <div className="mt-7 sm:mt-9 max-w-3xl">
              <div className="inline-flex flex-wrap items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-3.5 py-1 text-xs font-bold text-emerald-200 backdrop-blur-xs">
                <Icon
                  icon={PAGE_CONFIG.heroIcon}
                  className="h-4 w-4 text-[#34D399]"
                />
                <span>{DOCUMENT_DATA.effectiveMeta}</span>
              </div>

              <h1 className="mt-4 text-3xl sm:text-4xl lg:text-[42px] font-extrabold tracking-tight leading-[1.15] text-white">
                {DOCUMENT_DATA.title}
              </h1>

              <p className="mt-3 max-w-2xl text-sm sm:text-base leading-relaxed text-emerald-100/85">
                {PAGE_CONFIG.heroSubtitle}
              </p>

              {/* Quick Trust & Utility Pills */}
              <div className="hiilbox-no-print mt-6 flex flex-wrap items-center gap-2.5">
                <a
                  href="mailto:support@hiilbox.com"
                  className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-xs sm:text-sm font-semibold text-white backdrop-blur-md transition-colors hover:bg-white/20"
                >
                  <Icon icon="solar:letter-linear" className="h-4 w-4 text-[#34D399]" />
                  support@hiilbox.com
                </a>

                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-xs sm:text-sm font-semibold text-white backdrop-blur-md transition-colors hover:bg-white/20"
                >
                  <Icon icon="solar:printer-minimalistic-linear" className="h-4 w-4 text-[#34D399]" />
                  Print / Save PDF
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* ================= MOBILE STICKY "ON THIS PAGE" CONTEXT BAR ================= */}
        <div className="hiilbox-no-print sticky top-0 z-30 border-b border-gray-200/90 dark:border-gray-800 bg-white/95 dark:bg-darkgray/95 backdrop-blur-md lg:hidden">
          <button
            type="button"
            onClick={() => setMobileSheetOpen(true)}
            aria-expanded={mobileSheetOpen}
            className="flex min-h-[52px] w-full cursor-pointer items-center justify-between gap-3 px-4 py-2.5 text-left"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#01A14B]/12 px-2.5 py-1 text-[11px] font-extrabold text-[#018b41] dark:bg-[#01A14B]/25 dark:text-[#34D399]">
                <Icon icon="solar:list-bold" className="h-3.5 w-3.5" />
                {activeSection?.number
                  ? `${activeSection.number}/${sections.length - 1}`
                  : "Intro"}
              </span>
              <span className="truncate text-[13.5px] font-bold text-[#111c2d] dark:text-white">
                {activeSection?.title ?? "Contents"}
              </span>
            </div>

            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-dark px-2.5 py-1 text-xs font-bold text-[#16324F] dark:text-gray-200">
              Contents
              <Icon icon="solar:alt-arrow-down-linear" className="h-3.5 w-3.5" />
            </span>
          </button>

          {/* Live Reading Progress Hairline */}
          <div className="h-[2.5px] w-full bg-gray-100 dark:bg-gray-800">
            <div
              className="h-full bg-[#01A14B] transition-all duration-150"
              style={{ width: `${scrollProgress}%` }}
            />
          </div>
        </div>

        {/* ================= MAIN 2-COLUMN WORKSPACE ================= */}
        <div className="mx-auto max-w-[1218px] px-4 sm:px-6 py-7 sm:py-10 lg:py-12">
          <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[305px_minmax(0,1fr)] xl:grid-cols-[325px_minmax(0,1fr)] xl:gap-11">
            {/* ---------- DESKTOP INTERACTIVE STICKY SIDEBAR TOC ---------- */}
            <aside className="hiilbox-no-print hidden lg:block sticky top-24">
              <div className="flex max-h-[calc(100vh-7.5rem)] flex-col overflow-hidden rounded-3xl border border-gray-200/90 dark:border-gray-800 bg-white dark:bg-darkgray shadow-[0_12px_36px_rgba(15,45,65,0.05)]">
                {/* Sidebar Header + Reading Progress */}
                <div className="border-b border-gray-100 dark:border-gray-800 px-5 pt-5 pb-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-sm font-extrabold tracking-tight text-[#16324F] dark:text-white">
                      <Icon
                        icon="solar:widget-5-bold-duotone"
                        className="h-4 w-4 text-[#01A14B]"
                      />
                      Table of Contents
                    </span>
                    <span className="rounded-full bg-[#01A14B]/10 px-2.5 py-0.5 text-[11px] font-extrabold text-[#018b41] dark:bg-[#01A14B]/20 dark:text-[#34D399]">
                      {scrollProgress}%
                    </span>
                  </div>

                  {/* Linear Progress Track */}
                  <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
                    <div
                      className="h-full rounded-full bg-[#01A14B] transition-all duration-200"
                      style={{ width: `${scrollProgress}%` }}
                    />
                  </div>

                  {/* Quick Section Filter */}
                  <div className="relative mt-3.5 flex items-center">
                    <Icon
                      icon="solar:magnifer-linear"
                      className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-gray-400"
                    />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter sections..."
                      style={{ fontSize: "16px" }}
                      className="h-9 w-full rounded-xl border border-gray-200 dark:border-gray-700 bg-[#F6FAF7] dark:bg-dark pl-9 pr-7 text-xs font-medium text-[#111c2d] dark:text-white placeholder:text-gray-400 outline-none transition focus:border-[#01A14B] focus:bg-white dark:focus:bg-dark focus:ring-1 focus:ring-[#01A14B]"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery("")}
                        aria-label="Clear filter"
                        className="absolute right-2 flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-gray-400 hover:text-gray-700 dark:hover:text-white"
                      >
                        <Icon icon="solar:close-circle-bold" className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Scrollable Interactive Section Tree */}
                <nav
                  ref={desktopTocListRef}
                  aria-label="Table of contents"
                  className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-3 py-3 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-gray-200 dark:[&::-webkit-scrollbar-thumb]:bg-gray-700"
                >
                  {filteredSections.length === 0 ? (
                    <p className="px-3 py-6 text-center text-xs text-gray-400">
                      No sections match &ldquo;{searchQuery}&rdquo;
                    </p>
                  ) : (
                    <ul className="space-y-0.5">
                      {filteredSections.map((sec) => {
                        const secIdx = sections.findIndex((s) => s.id === sec.id);
                        const isActive = sec.id === activeSectionId;
                        const isPassed = secIdx < activeSectionIndex;
                        const showSubs =
                          sec.subheadings.length > 0 &&
                          (Boolean(normalizedQuery) ||
                            (expandedSections[sec.id] ?? isActive));

                        return (
                          <li key={sec.id}>
                            <div
                              ref={(el) => {
                                desktopItemRefs.current[sec.id] = el;
                              }}
                              className={`group relative flex items-center justify-between gap-1 rounded-xl px-2.5 py-2 transition-all ${
                                isActive
                                  ? "bg-[#01A14B]/10 text-[#018b41] dark:bg-[#01A14B]/20 dark:text-[#34D399]"
                                  : "text-[#475569] hover:bg-gray-100/80 hover:text-[#111c2d] dark:text-gray-300 dark:hover:bg-white/5 dark:hover:text-white"
                              }`}
                            >
                              {isActive && (
                                <span
                                  aria-hidden="true"
                                  className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-[#01A14B]"
                                />
                              )}

                              <button
                                type="button"
                                onClick={() => jumpToHeading(sec.id, sec.id)}
                                className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left"
                              >
                                <span
                                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-[11px] font-extrabold transition-colors ${
                                    isActive
                                      ? "bg-[#01A14B] text-white shadow-xs"
                                      : isPassed
                                        ? "bg-[#E6F6ED] text-[#018b41] dark:bg-[#01A14B]/20 dark:text-[#34D399]"
                                        : "bg-gray-100 text-gray-500 group-hover:bg-gray-200/80 dark:bg-gray-800 dark:text-gray-400"
                                  }`}
                                >
                                  {sec.number ? (
                                    sec.number
                                  ) : (
                                    <Icon
                                      icon="solar:hand-heart-bold"
                                      className="h-3.5 w-3.5"
                                    />
                                  )}
                                </span>
                                <span
                                  className={`truncate text-[13px] leading-snug ${
                                    isActive ? "font-extrabold" : "font-semibold"
                                  }`}
                                >
                                  {sec.title}
                                </span>
                              </button>

                              {sec.subheadings.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => toggleExpandSection(sec.id)}
                                  aria-label={`Toggle subsections for ${sec.title}`}
                                  className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-gray-400 hover:bg-black/5 hover:text-gray-700 dark:hover:bg-white/10 dark:hover:text-white"
                                >
                                  <Icon
                                    icon="solar:alt-arrow-down-linear"
                                    className={`h-3.5 w-3.5 transition-transform duration-200 ${
                                      showSubs ? "rotate-180 text-[#01A14B]" : ""
                                    }`}
                                  />
                                </button>
                              )}
                            </div>

                            {/* Nested Subheadings */}
                            {showSubs && (
                              <ul className="mt-0.5 mb-1.5 ml-5 space-y-0.5 border-l border-[#01A14B]/25 pl-2.5">
                                {sec.subheadings
                                  .filter(
                                    (sub) =>
                                      !normalizedQuery ||
                                      sec.fullTitle
                                        .toLowerCase()
                                        .includes(normalizedQuery) ||
                                      sub.title
                                        .toLowerCase()
                                        .includes(normalizedQuery)
                                  )
                                  .map((sub) => {
                                    const isSubActive = activeSubId === sub.id;
                                    return (
                                      <li
                                        key={sub.id}
                                        ref={(el) => {
                                          desktopItemRefs.current[sub.id] = el;
                                        }}
                                      >
                                        <button
                                          type="button"
                                          onClick={() =>
                                            jumpToHeading(sub.id, sec.id)
                                          }
                                          className={`w-full cursor-pointer rounded-lg px-2 py-1.5 text-left text-xs leading-snug transition-colors ${
                                            isSubActive
                                              ? "bg-[#01A14B]/10 font-bold text-[#018b41] dark:text-[#34D399]"
                                              : "font-medium text-[#5a6a85] hover:bg-gray-100/70 hover:text-[#111c2d] dark:text-gray-400 dark:hover:bg-white/5 dark:hover:text-white"
                                          }`}
                                        >
                                          {sub.title}
                                        </button>
                                      </li>
                                    );
                                  })}
                              </ul>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </nav>

                {/* Sidebar Bottom Utilities */}
                <div className="flex items-center justify-between gap-2 border-t border-gray-100 dark:border-gray-800 bg-gray-50/70 dark:bg-dark/40 px-4 py-3">
                  <button
                    type="button"
                    onClick={() =>
                      window.scrollTo({ top: 0, behavior: "smooth" })
                    }
                    className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-bold text-[#5a6a85] transition-colors hover:text-[#01A14B] dark:text-gray-400 dark:hover:text-[#34D399]"
                  >
                    <Icon icon="solar:arrow-up-linear" className="h-3.5 w-3.5" />
                    Top
                  </button>

                  <Link
                    href={PAGE_CONFIG.companionHref}
                    className="inline-flex items-center gap-1 text-xs font-bold text-[#01A14B] hover:underline dark:text-[#34D399]"
                  >
                    {PAGE_CONFIG.companionLabel}
                    <Icon
                      icon="solar:arrow-right-linear"
                      className="h-3.5 w-3.5"
                    />
                  </Link>
                </div>
              </div>
            </aside>

            {/* ---------- LEGAL DOCUMENT CONTENT CARD ---------- */}
            <div ref={articleRef} className="min-w-0 w-full">
              <article className="rounded-3xl border border-gray-200/90 dark:border-gray-800 bg-white dark:bg-darkgray px-5 py-7 sm:px-9 sm:py-10 lg:px-11 lg:py-12 shadow-[0_14px_44px_rgba(15,45,65,0.05)]">
                <div className="divide-y divide-gray-100 dark:divide-gray-800/90">
                  {sections.map((sec, sIdx) => (
                    <section
                      key={sec.id}
                      aria-labelledby={sec.id}
                      className={
                        sIdx === 0 ? "pb-9 sm:pb-11" : "py-9 sm:py-11 last:pb-2"
                      }
                    >
                      {/* Section H2 Heading with Badge + Copy-Link Anchor */}
                      <div className="group flex items-start justify-between gap-3">
                        <h2
                          id={sec.id}
                          className="scroll-mt-32 lg:scroll-mt-28 flex flex-wrap items-center gap-3 text-xl sm:text-2xl font-extrabold tracking-tight text-[#16324F] dark:text-white"
                        >
                          {sec.number ? (
                            <span className="inline-flex h-8 min-w-[32px] shrink-0 items-center justify-center rounded-xl bg-[#E6F6ED] dark:bg-[#01A14B]/20 px-2.5 text-sm font-extrabold text-[#018b41] dark:text-[#34D399]">
                              {sec.number}
                            </span>
                          ) : (
                            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#E6F6ED] dark:bg-[#01A14B]/20 text-[#01A14B] dark:text-[#34D399]">
                              <Icon
                                icon="solar:hand-heart-bold"
                                className="h-4 w-4"
                              />
                            </span>
                          )}
                          <span>{sec.title}</span>
                        </h2>

                        <button
                          type="button"
                          onClick={() => copyAnchorLink(sec.id)}
                          title="Copy link to this section"
                          aria-label={`Copy link to ${sec.fullTitle}`}
                          className="hiilbox-no-print mt-1 inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-transparent px-2 text-xs font-semibold text-gray-400 opacity-80 transition-all hover:border-gray-200 hover:bg-gray-50 hover:text-[#01A14B] sm:opacity-0 sm:group-hover:opacity-100 dark:hover:border-gray-700 dark:hover:bg-dark"
                        >
                          {copiedId === sec.id ? (
                            <>
                              <Icon
                                icon="solar:check-circle-bold"
                                className="h-3.5 w-3.5 text-[#01A14B]"
                              />
                              <span className="text-[#01A14B]">Copied</span>
                            </>
                          ) : (
                            <Icon
                              icon="solar:link-minimalistic-2-linear"
                              className="h-4 w-4"
                            />
                          )}
                        </button>
                      </div>

                      {/* Section Body Blocks */}
                      <div className="mt-5 space-y-4 text-[15px] sm:text-[15.5px] leading-[1.75] text-[#334155] dark:text-gray-300">
                        {sec.blocks.map((block, bIdx) => {
                          if (block.kind === "h3") {
                            return (
                              <h3
                                key={bIdx}
                                id={block.id}
                                className="scroll-mt-32 lg:scroll-mt-28 pt-4 text-[17px] sm:text-lg font-extrabold tracking-tight text-[#16324F] dark:text-gray-100"
                              >
                                {block.title}
                              </h3>
                            );
                          }

                          if (block.kind === "h4") {
                            return (
                              <h4
                                key={bIdx}
                                id={block.id}
                                className="scroll-mt-32 lg:scroll-mt-28 pt-2.5 flex items-center gap-2 text-[15px] sm:text-base font-bold text-[#018b41] dark:text-[#34D399]"
                              >
                                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#01A14B]" />
                                <span>{block.title}</span>
                              </h4>
                            );
                          }

                          if (block.kind === "p") {
                            return (
                              <p key={bIdx} className="break-words">
                                <InlineRenderer tokens={block.content} />
                              </p>
                            );
                          }

                          if (block.kind === "list") {
                            if (block.ordered) {
                              return (
                                <ol
                                  key={bIdx}
                                  className="my-3 space-y-2.5 pl-1"
                                >
                                  {block.items.map((item, iIdx) => (
                                    <li
                                      key={iIdx}
                                      className="flex items-start gap-3"
                                    >
                                      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#F2F9F5] dark:bg-[#01A14B]/15 text-xs font-extrabold text-[#018b41] dark:text-[#34D399]">
                                        {iIdx + 1}
                                      </span>
                                      <span className="min-w-0 flex-1">
                                        <InlineRenderer tokens={item} />
                                      </span>
                                    </li>
                                  ))}
                                </ol>
                              );
                            }

                            return (
                              <ul key={bIdx} className="my-3 space-y-2.5 pl-1">
                                {block.items.map((item, iIdx) => (
                                  <li
                                    key={iIdx}
                                    className="flex items-start gap-3"
                                  >
                                    <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#01A14B]" />
                                    <span className="min-w-0 flex-1">
                                      <InlineRenderer tokens={item} />
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            );
                          }

                          if (block.kind === "blockquote") {
                            return (
                              <blockquote
                                key={bIdx}
                                className="my-5 rounded-2xl border border-[#01A14B]/25 border-l-4 border-l-[#01A14B] bg-[#F6FAF7] dark:bg-[#01A14B]/10 p-5 sm:p-6 shadow-xs"
                              >
                                <div className="space-y-3 text-sm sm:text-[14.5px] leading-relaxed text-[#334155] dark:text-gray-200">
                                  {block.paragraphs.map((para, pIdx) => (
                                    <p key={pIdx}>
                                      <InlineRenderer
                                        tokens={para}
                                        inBlockquote={true}
                                      />
                                    </p>
                                  ))}
                                </div>
                              </blockquote>
                            );
                          }

                          if (block.kind === "table") {
                            return (
                              <div
                                key={bIdx}
                                className="my-6 w-full max-w-full overflow-hidden rounded-2xl border border-gray-200/90 dark:border-gray-800 bg-white dark:bg-dark/60 shadow-xs"
                              >
                                <div className="w-full overflow-x-auto overscroll-x-contain">
                                  <table className="w-full min-w-[520px] border-collapse text-left text-sm">
                                    {block.headers.length > 0 && (
                                      <thead>
                                        <tr className="border-b border-gray-200/90 dark:border-gray-800 bg-[#F2F9F5] dark:bg-[#01A14B]/15">
                                          {block.headers.map((hCell, hIdx) => (
                                            <th
                                              key={hIdx}
                                              className="px-4 py-3.5 text-xs font-extrabold uppercase tracking-wider text-[#16324F] dark:text-emerald-300 align-top"
                                            >
                                              <InlineRenderer tokens={hCell} />
                                            </th>
                                          ))}
                                        </tr>
                                      </thead>
                                    )}
                                    <tbody className="divide-y divide-gray-100 dark:divide-gray-800/80">
                                      {block.rows.map((row, rIdx) => (
                                        <tr
                                          key={rIdx}
                                          className="transition-colors hover:bg-[#F9FCFA] dark:hover:bg-white/[0.02]"
                                        >
                                          {row.map((cell, cIdx) => (
                                            <td
                                              key={cIdx}
                                              className={`px-4 py-3.5 align-top leading-relaxed ${
                                                cIdx === 0
                                                  ? "font-semibold text-[#111c2d] dark:text-white"
                                                  : "text-[#475569] dark:text-gray-300"
                                              }`}
                                            >
                                              <InlineRenderer tokens={cell} />
                                            </td>
                                          ))}
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            );
                          }

                          return null;
                        })}
                      </div>
                    </section>
                  ))}
                </div>
              </article>

              {/* Bottom Support & Companion Policy Card */}
              <div className="hiilbox-no-print mt-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 rounded-3xl border border-[#01A14B]/20 bg-white dark:bg-darkgray p-6 sm:p-7 shadow-[0_10px_30px_rgba(15,45,65,0.04)]">
                <div className="flex items-start gap-3.5">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#E6F6ED] dark:bg-[#01A14B]/20 text-[#01A14B] dark:text-[#34D399]">
                    <Icon
                      icon="solar:shield-check-bold-duotone"
                      className="h-6 w-6"
                    />
                  </span>
                  <div>
                    <h3 className="text-base font-extrabold text-[#16324F] dark:text-white">
                      Have questions about {PAGE_CONFIG.shortTitle}?
                    </h3>
                    <p className="mt-1 text-xs sm:text-sm text-[#5a6a85] dark:text-gray-400">
                      Reach our team at{" "}
                      <a
                        href="mailto:support@hiilbox.com"
                        className="font-bold text-[#01A14B] hover:underline dark:text-[#34D399]"
                      >
                        support@hiilbox.com
                      </a>{" "}
                      or review our companion policy.
                    </p>
                  </div>
                </div>

                <Link
                  href={PAGE_CONFIG.companionHref}
                  className="inline-flex w-full sm:w-auto shrink-0 items-center justify-center gap-2 rounded-xl bg-[#01A14B] px-5 py-3 text-sm font-bold text-white shadow-xs transition-colors hover:bg-[#018b41]"
                >
                  <span>Read {PAGE_CONFIG.companionLabel}</span>
                  <Icon icon="solar:arrow-right-linear" className="h-4 w-4" />
                </Link>
              </div>
            </div>
          </div>
        </div>

        {/* ================= MOBILE THUMB-ZONE FLOATING TOC PILL ================= */}
        {showFloatingToc && !mobileSheetOpen && (
          <div
            style={{ marginBottom: "env(safe-area-inset-bottom, 0px)" }}
            className="hiilbox-no-print fixed right-4 bottom-5 z-40 flex items-center overflow-hidden rounded-full border border-white/15 bg-[#16324F]/95 dark:bg-[#022A15]/95 text-white shadow-[0_14px_34px_rgba(17,28,45,0.32)] backdrop-blur-md lg:hidden animate-in fade-in slide-in-from-bottom-3 duration-200"
          >
            <button
              type="button"
              onClick={() => setMobileSheetOpen(true)}
              className="flex min-h-[46px] cursor-pointer items-center gap-2.5 pl-3.5 pr-3 text-xs font-extrabold"
            >
              <svg
                width={ringSize}
                height={ringSize}
                viewBox={`0 0 ${ringSize} ${ringSize}`}
                className="-rotate-90 shrink-0"
              >
                <circle
                  cx={ringSize / 2}
                  cy={ringSize / 2}
                  r={ringRadius}
                  fill="none"
                  stroke="rgba(255,255,255,0.2)"
                  strokeWidth={ringStroke}
                />
                <circle
                  cx={ringSize / 2}
                  cy={ringSize / 2}
                  r={ringRadius}
                  fill="none"
                  stroke="#12C48B"
                  strokeWidth={ringStroke}
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringDashoffset}
                />
              </svg>
              <span>Contents</span>
            </button>

            <span className="h-5 w-px bg-white/15" aria-hidden="true" />

            <button
              type="button"
              onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
              aria-label="Scroll back to top"
              className="flex min-h-[46px] w-11 cursor-pointer items-center justify-center text-white/85 transition-colors hover:text-white"
            >
              <Icon icon="solar:arrow-up-linear" className="h-4 w-4" />
            </button>
          </div>
        )}

        {mounted &&
          typeof document !== "undefined" &&
          mobileBottomSheet &&
          createPortal(mobileBottomSheet, document.body)}
      </main>
    </ThemeShell>
  );
}