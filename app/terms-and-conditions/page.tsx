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
  "docType": "terms",
  "shortTitle": "these Terms",
  "heroIcon": "solar:document-text-bold",
  "heroSubtitle": "How HiilBox works, how every Fundraiser is verified and tracked, and the clear rules that protect Donors, Organizers, Beneficiaries and Organizations.",
  "companionHref": "/privacy-policy",
  "companionLabel": "Privacy Policy"
};

const DOCUMENT_DATA = ({
  "title": "HiilBox Terms of Service",
  "effectiveMeta": "Effective date: 15 December 2026 · Version 1.0",
  "sections": [
    {"id": "welcome-to-hiilbox", "number": null, "title": "Welcome to HiilBox", "fullTitle": "Welcome to HiilBox", "subheadings": [], "blocks": [{"kind": "p", "content": [{"t": "text", "v": "HiilBox is a box of hope: a digital crowdfunding platform open to people everywhere in the world, where every Fundraiser is verified and every Donation is tracked. These Terms explain how HiilBox works, what we do for you, and what we ask of you when you start a Fundraiser, give a Donation or use our website and apps. Please read them carefully. If you have any questions about these Terms, please contact us at "}, {"t": "link", "v": "support@hiilbox.com", "href": "mailto:support@hiilbox.com"}, {"t": "text", "v": "."}]}, {"kind": "p", "content": [{"t": "text", "v": "These Terms apply to everyone who uses HiilBox: people who start Fundraisers, people who donate, Beneficiaries and visitors. Organizations that raise money on HiilBox must also accept our Beneficiary and Organization Terms."}]}]},
    {"id": "introduction", "number": "1", "title": "Introduction", "fullTitle": "1. Introduction", "subheadings": [{"id": "purpose-of-these-terms", "title": "1.1 Purpose of these Terms"}, {"id": "accepting-these-terms", "title": "1.2 Accepting these Terms"}, {"id": "a-quick-note-on-disputes", "title": "1.3 A quick note on disputes"}, {"id": "language", "title": "1.4 Language"}], "blocks": [{"kind": "h3", "id": "purpose-of-these-terms", "title": "1.1 Purpose of these Terms"}, {"kind": "p", "content": [{"t": "text", "v": "These Terms of Service (“Terms”) are an agreement between you and HiilBox LTD (“HiilBox”, “we”, “us” or “our”). HiilBox is a technology company based in the Republic of Somaliland. We run a digital crowdfunding platform that anyone in the world can use."}]}, {"kind": "p", "content": [{"t": "text", "v": "These Terms work together with "}, {"t": "link", "v": "our Privacy Policy", "href": "/privacy-policy"}, {"t": "text", "v": ", our Cookie Policy and the other policies listed in section 21.2. You can find all of them on our Legal page at "}, {"t": "link", "v": "hiilbox.com/legal", "href": "/privacy-policy"}, {"t": "text", "v": "."}]}, {"kind": "h3", "id": "accepting-these-terms", "title": "1.2 Accepting these Terms"}, {"kind": "p", "content": [{"t": "text", "v": "These Terms apply whenever you visit or use hiilbox.com, our apps or any of our services (together, the “Platform”). By creating an account, starting a Fundraiser or making a Donation, you accept these Terms. If you do not accept them, please do not use the Platform."}]}, {"kind": "h3", "id": "a-quick-note-on-disputes", "title": "1.3 A quick note on disputes"}, {"kind": "p", "content": [{"t": "text", "v": "If you have a problem with HiilBox, please talk to us first. Disputes that we cannot settle together go to mediation in Hargeisa and then, if needed, to the courts of Hargeisa, Republic of Somaliland. Please read section 19 carefully, because it explains how disputes are handled and the time limit for bringing a claim."}]}, {"kind": "h3", "id": "language", "title": "1.4 Language"}, {"kind": "p", "content": [{"t": "text", "v": "These Terms are available in English and Somali. If the two versions ever differ, the English version applies."}]}]},
    {"id": "definitions", "number": "2", "title": "Definitions", "fullTitle": "2. Definitions", "subheadings": [], "blocks": [{"kind": "p", "content": [{"t": "text", "v": "In these Terms, words that start with a capital letter have the meanings below."}]}, {"kind": "table", "headers": [[{"t": "text", "v": "Word"}], [{"t": "text", "v": "What it means"}]], "rows": [[[{"t": "text", "v": "Account"}], [{"t": "text", "v": "Your registered HiilBox account"}]], [[{"t": "text", "v": "Beneficiary"}], [{"t": "text", "v": "The person or group a Fundraiser is for, when that is not the Organizer. A Beneficiary receives payouts only if we approve it under section 7.3"}]], [[{"t": "text", "v": "Donation"}], [{"t": "text", "v": "The money a Donor gives to a Fundraiser through the Platform, before fees"}]], [[{"t": "text", "v": "Donor"}], [{"t": "text", "v": "Anyone who makes a Donation"}]], [[{"t": "text", "v": "Fundraiser"}], [{"t": "text", "v": "A page on the Platform that asks people to donate for a stated purpose that we have approved"}]], [[{"t": "text", "v": "HiilBox Guarantee"}], [{"t": "text", "v": "Our refund promise to Donors, explained in section 7.5"}]], [[{"t": "text", "v": "HiilBox Wallet"}], [{"t": "text", "v": "The part of your Account that shows your Fundraiser money and lets you withdraw it (section 7.1)"}]], [[{"t": "text", "v": "Organization"}], [{"t": "text", "v": "A registered body, such as an NGO, school, mosque committee, company or registered community group, that runs a Fundraiser through an authorized representative"}]], [[{"t": "text", "v": "Organizer"}], [{"t": "text", "v": "The verified adult who creates and manages a Fundraiser. For an Organization Fundraiser, the Organization and its authorized representative"}]], [[{"t": "text", "v": "Payment Gateway"}], [{"t": "text", "v": "A licensed company that collects or pays out money for us. There are two kinds: Mobile money and Cards (section 5.1)"}]], [[{"t": "text", "v": "Payout Account"}], [{"t": "text", "v": "The mobile money wallet or bank account, in your own verified name, that receives your payouts"}]], [[{"t": "text", "v": "Tip"}], [{"t": "text", "v": "An optional extra amount a Donor can give to HiilBox to support our work. A Tip is not a Donation"}]], [[{"t": "text", "v": "User Content"}], [{"t": "text", "v": "Anything people post on the Platform, such as text, photos, videos and documents"}]]]}]},
    {"id": "the-services-we-provide", "number": "3", "title": "The Services We Provide", "fullTitle": "3. The Services We Provide", "subheadings": [{"id": "what-hiilbox-does", "title": "3.1 What HiilBox does"}, {"id": "our-role-and-its-limits", "title": "3.2 Our role and its limits"}, {"id": "changing-pausing-or-stopping-the-services", "title": "3.3 Changing, pausing or stopping the Services"}, {"id": "featured-fundraisers-and-search-results", "title": "3.4 Featured Fundraisers and search results"}, {"id": "testing-new-features", "title": "3.5 Testing new features"}], "blocks": [{"kind": "h3", "id": "what-hiilbox-does", "title": "3.1 What HiilBox does"}, {"kind": "p", "content": [{"t": "text", "v": "HiilBox connects Donors with verified Fundraisers so that individuals, communities and organizations can raise money for meaningful causes. Our main categories are medical assistance, education support, community development, emergency relief, religious and charitable causes (such as mosques and Ramadan feeding programmes), and social welfare for vulnerable individuals and families. This includes causes such as orphans, water, food aid, shelter and the environment, and other lawful causes we approve. We review each Fundraiser, collect Donations through licensed Payment Gateways and pay the money to the verified Organizer."}]}, {"kind": "h3", "id": "our-role-and-its-limits", "title": "3.2 Our role and its limits"}, {"kind": "p", "content": [{"t": "text", "v": "We are "}, {"t": "text", "v": "not", "m": ["bold"]}, {"t": "text", "v": " a bank, charity, money transfer or remittance business, electronic money issuer, broker or investment service. We do not accept cash, we do not offer stored-value or electronic money accounts, and we do not pay suppliers or other third parties."}]}, {"kind": "p", "content": [{"t": "text", "v": "We do not ask for Donations on behalf of any Fundraiser, we do not endorse any cause, and we cannot promise that a Fundraiser will reach its target or achieve its purpose."}]}, {"kind": "p", "content": [{"t": "text", "v": "We check Fundraisers for risk and evidence, but we cannot confirm every statement an Organizer makes. Organizers are responsible for what they say and for how they use the money. If you are a Donor, please make your own decision before you give."}]}, {"kind": "h3", "id": "changing-pausing-or-stopping-the-services", "title": "3.3 Changing, pausing or stopping the Services"}, {"kind": "p", "content": [{"t": "text", "v": "We may change, add or remove features of the Platform. If a change significantly reduces what you can do, we will tell you in advance, unless we must act urgently for security or legal reasons."}]}, {"kind": "h3", "id": "featured-fundraisers-and-search-results", "title": "3.4 Featured Fundraisers and search results"}, {"kind": "p", "content": [{"t": "text", "v": "We order search results and category pages by how well they match the search, recent activity, location, category and how complete the Fundraiser is. We may feature some Fundraisers, for example during an emergency or Ramadan. Featuring a Fundraiser is not an endorsement, and nobody can pay us to be featured."}]}, {"kind": "h3", "id": "testing-new-features", "title": "3.5 Testing new features"}, {"kind": "p", "content": [{"t": "text", "v": "We may test new designs and features with some users before releasing them to everyone."}]}]},
    {"id": "account-creation-and-eligibility", "number": "4", "title": "Account Creation and Eligibility", "fullTitle": "4. Account Creation and Eligibility", "subheadings": [{"id": "what-you-need-to-register", "title": "4.1 What you need to register"}, {"id": "where-you-can-use-hiilbox", "title": "4.2 Where you can use HiilBox"}, {"id": "age-requirement", "title": "4.3 Age requirement"}, {"id": "keeping-your-account-safe", "title": "4.4 Keeping your Account safe"}, {"id": "messages-sms-and-mobile-services", "title": "4.5 Messages, SMS and mobile services"}], "blocks": [{"kind": "h3", "id": "what-you-need-to-register", "title": "4.1 What you need to register"}, {"kind": "p", "content": [{"t": "text", "v": "Please give us accurate, current and complete information, and keep it up to date."}]}, {"kind": "p", "content": [{"t": "text", "v": "Each person can have one personal Account. Do not use another person’s Account, phone number or payment method, and do not pretend to be someone else."}]}, {"kind": "p", "content": [{"t": "text", "v": "We may ask you to verify your identity at any time, and we may limit your Account until you do."}]}, {"kind": "h3", "id": "where-you-can-use-hiilbox", "title": "4.2 Where you can use HiilBox"}, {"kind": "p", "content": [{"t": "text", "v": "You cannot use the Platform if you, or anyone you act for, are named on a sanctions list that applies to us, including United Nations Security Council lists, or are otherwise barred by law."}]}, {"kind": "p", "content": [{"t": "text", "v": "HiilBox is open to everyone, everywhere in the world.", "m": ["bold"]}, {"t": "text", "v": " You can create an Account, start a Fundraiser or donate from any country, unless the law or sanctions prevent it. "}, {"t": "text", "v": "Payouts, however, are local only:", "m": ["bold"]}, {"t": "text", "v": " we pay out only to a local mobile money wallet or a local bank account in your own verified name (section 7.2). Before you start a Fundraiser, please make sure you have, or can open, such an account."}]}, {"kind": "p", "content": [{"t": "text", "v": "An Organization must be legally registered, or approved by us as a documented community group, and must act through a representative it has authorized in writing."}]}, {"kind": "h3", "id": "age-requirement", "title": "4.3 Age requirement"}, {"kind": "p", "content": [{"t": "text", "v": "To create an Account, start a Fundraiser or receive a payout, you must be at least 18 years old and legally able to enter into an agreement."}]}, {"kind": "h3", "id": "keeping-your-account-safe", "title": "4.4 Keeping your Account safe"}, {"kind": "p", "content": [{"t": "text", "v": "You are responsible for everything done through your Account. Keep your password and one-time codes private. If you think someone else has used your Account, tell us straight away at "}, {"t": "link", "v": "support@hiilbox.com", "href": "mailto:support@hiilbox.com"}, {"t": "text", "v": "."}]}, {"kind": "h3", "id": "messages-sms-and-mobile-services", "title": "4.5 Messages, SMS and mobile services"}, {"kind": "p", "content": [{"t": "text", "v": "When you create an Account or make a Donation, you agree that we can send you service messages by email, SMS, WhatsApp, phone or in-app notification. These include verification codes, receipts, payout and security alerts, requests for information and notices about changes to these Terms. You cannot switch off service messages while you use the Platform, because we need them to keep you and your money safe."}]}, {"kind": "p", "content": [{"t": "text", "v": "We send news, appeals and other marketing only if you agree. You can stop them at any time by using the unsubscribe link, replying STOP to an SMS, or changing your Account settings."}]}, {"kind": "p", "content": [{"t": "text", "v": "Your mobile network may charge you for messages. "}, {"t": "text", "v": "We will never ask for your password, PIN or full card number by message or phone.", "m": ["bold"]}]}]},
    {"id": "payment-gateways", "number": "5", "title": "Payment Gateways", "fullTitle": "5. Payment Gateways", "subheadings": [{"id": "how-donors-pay", "title": "5.1 How Donors pay"}, {"id": "currencies", "title": "5.2 Currencies"}, {"id": "where-fundraiser-money-is-kept", "title": "5.3 Where Fundraiser money is kept"}], "blocks": [{"kind": "h3", "id": "how-donors-pay", "title": "5.1 How Donors pay"}, {"kind": "p", "content": [{"t": "text", "v": "How Donors pay.", "m": ["bold"]}, {"t": "text", "v": " We accept Donations through two kinds of licensed Payment Gateway:"}]}, {"kind": "table", "headers": [[{"t": "text", "v": "Kind"}], [{"t": "text", "v": "What it includes"}]], "rows": [[[{"t": "text", "v": "Mobile money"}], [{"t": "text", "v": "WaafiPay (EVC Plus, ZAAD, SAHAL, Jeeb), eDahab, Premier Wallet, Kaash Plus and My Cash"}]], [[{"t": "text", "v": "Cards"}], [{"t": "text", "v": "Visa and Mastercard, including Apple Pay and Google Pay, through our card gateway partner, SifaloPay"}]]]}, {"kind": "p", "content": [{"t": "text", "v": "Each Payment Gateway’s own terms also apply to you. We are not responsible for delays or errors caused by a Payment Gateway, but we will help you raise them with the gateway."}]}, {"kind": "h3", "id": "currencies", "title": "5.2 Currencies"}, {"kind": "p", "content": [{"t": "text", "v": "All Donations and payouts are in "}, {"t": "text", "v": "US dollars (USD)", "m": ["bold"]}, {"t": "text", "v": " or "}, {"t": "text", "v": "Somaliland shillings (SLSH)", "m": ["bold"]}, {"t": "text", "v": "."}]}, {"kind": "h3", "id": "where-fundraiser-money-is-kept", "title": "5.3 Where Fundraiser money is kept"}, {"kind": "p", "content": [{"t": "text", "v": "Where the money is kept.", "m": ["bold"]}, {"t": "text", "v": " SifaloPay, our settlement partner, settles the Donations collected through our Payment Gateways into HiilBox’s own account, which is set aside for Fundraisers. We keep a separate record for each Fundraiser, check it against our accounts every working day, and never use Fundraiser money for our own costs or to cover another Fundraiser. Fundraiser money is not a deposit and earns no interest."}]}]},
    {"id": "user-responsibilities-and-obligations", "number": "6", "title": "User Responsibilities and Obligations", "fullTitle": "6. User Responsibilities and Obligations", "subheadings": [{"id": "organizers", "title": "6.1 Organizers"}, {"id": "donors", "title": "6.2 Donors"}, {"id": "tax-responsibilities", "title": "6.3 Tax responsibilities"}, {"id": "beneficiaries", "title": "6.4 Beneficiaries"}, {"id": "messages-and-comments", "title": "6.5 Messages and comments"}], "blocks": [{"kind": "h3", "id": "organizers", "title": "6.1 Organizers"}, {"kind": "h4", "id": "a-starting-a-fundraiser", "title": "(a) Starting a Fundraiser"}, {"kind": "p", "content": [{"t": "text", "v": "You can raise money for yourself, for another person or group (a Beneficiary), or for your Organization."}]}, {"kind": "p", "content": [{"t": "text", "v": "Before we publish your Fundraiser, you need to give us:"}]}, {"kind": "list", "ordered": true, "items": [[{"t": "text", "v": "your full legal name, nationality, phone number, email and address or location;"}], [{"t": "text", "v": "a valid national identity card or passport, and a live selfie or video check that we match to it;"}], [{"t": "text", "v": "your Fundraiser’s title, category, purpose, target, currency, expected duration and how the money will be spent;"}], [{"t": "text", "v": "evidence of the need, such as a hospital estimate, school fee statement, project budget or a dated description of an emergency;"}], [{"t": "text", "v": "your Payout Account, in your own name, and the currency you want to be paid in;"}], [{"t": "text", "v": "your confirmation that everything you have told us is true, and your acceptance of these Terms and "}, {"t": "link", "v": "our Privacy Policy", "href": "/privacy-policy"}, {"t": "text", "v": "."}]]}, {"kind": "p", "content": [{"t": "text", "v": "We may ask for more information or documents if the law or the level of risk requires it. Your supporting documents stay private. We never publish them."}]}, {"kind": "h4", "id": "b-how-we-review-your-fundraiser", "title": "(b) How we review your Fundraiser"}, {"kind": "p", "content": [{"t": "text", "v": "We review every Fundraiser "}, {"t": "text", "v": "before", "m": ["bold"]}, {"t": "text", "v": " it goes live. We check identity, authority, evidence, sanctions lists and risk. We aim to finish reviewing a complete application within one business day. Higher-risk Fundraisers take longer."}]}, {"kind": "p", "content": [{"t": "text", "v": "After our review, we will approve your Fundraiser (sometimes with conditions), ask you for more evidence, or decline it. We review urgent appeals first, but we never skip the required checks."}]}, {"kind": "p", "content": [{"t": "text", "v": "If we decline your Fundraiser, we will tell you, and you can ask us to look at it again under section 19. Sometimes the law does not allow us to give every reason (section 14.4)."}]}, {"kind": "p", "content": [{"t": "text", "v": "We may correct formatting, spelling or the category on your Fundraiser page. We will not change the meaning of your story without your agreement."}]}, {"kind": "h4", "id": "c-what-you-promise-as-an-organizer", "title": "(c) What you promise as an Organizer"}, {"kind": "p", "content": [{"t": "text", "v": "When you run a Fundraiser, you promise that:"}]}, {"kind": "list", "ordered": true, "items": [[{"t": "text", "v": "everything you say about the Fundraiser, any Beneficiary and the use of the money is true, complete and not misleading, and your photos and documents are genuine;"}], [{"t": "text", "v": "you will use the money only for the purpose we approved;"}], [{"t": "text", "v": "you will update the Fundraiser quickly if anything changes, including if the need is fully or partly met from somewhere else;"}], [{"t": "text", "v": "you will keep receipts and records of how the money was spent for at least five years, and show them to us if we ask;"}], [{"t": "text", "v": "you will not offer goods, services, prizes, interest or anything else of value in return for a Donation;"}], [{"t": "text", "v": "you will follow all laws that apply to you, including tax and anti-money laundering laws."}]]}, {"kind": "p", "content": [{"t": "text", "v": "If you break these promises, we may take the steps in section 16."}]}, {"kind": "h4", "id": "d-raising-money-for-someone-else", "title": "(d) Raising money for someone else"}, {"kind": "p", "content": [{"t": "text", "v": "Ask their permission first.", "m": ["bold"]}, {"t": "text", "v": " Before we publish your Fundraiser, you must give us the Beneficiary’s name, contact details or location, their identity document or other suitable evidence, your relationship to them, and their consent or your documented authority to act for them."}]}, {"kind": "p", "content": [{"t": "text", "v": "Children and people who cannot manage their own affairs.", "m": ["bold"]}, {"t": "text", "v": " A Fundraiser for someone under 18, or for an adult who cannot legally manage money, must be run by their parent, legal guardian, other lawful representative, or a verified Organization caring for them. We verify that person’s identity and authority. The money must be used only for the child’s or adult’s benefit. Please do not publish a child’s full name, school or health details beyond what is needed."}]}, {"kind": "p", "content": [{"t": "text", "v": "Who we pay.", "m": ["bold"]}, {"t": "text", "v": " We pay you, into your own Payout Account, unless we have approved paying a verified Beneficiary directly under section 7.3. We never pay a hospital, school, supplier or any other third party, even if you ask us to."}]}, {"kind": "p", "content": [{"t": "text", "v": "Your duty to deliver.", "m": ["bold"]}, {"t": "text", "v": " You must pass each payout to the Beneficiary, or spend it for them as you described, within 14 days. Within 30 days of each payout, please upload proof, such as the Beneficiary’s signed acknowledgment, invoices or receipts. If proof is missing, we will hold further payouts."}]}, {"kind": "h4", "id": "e-fundraisers-for-organizations", "title": "(e) Fundraisers for Organizations"}, {"kind": "p", "content": [{"t": "text", "v": "An Organization must give us its registered name and number, registration certificate (for an NGO in Somaliland, its current registration with the Ministry of Planning and National Development; for an NGO in Somalia, its current registration with the relevant authority where it operates), address, activities, the people who control it, a written authority for its representative, and a description and budget for the project."}]}, {"kind": "p", "content": [{"t": "text", "v": "The representative must also verify their own identity under section 6.1(a). We pay only into the Organization’s own account."}]}, {"kind": "p", "content": [{"t": "text", "v": "A religious group that is not registered, such as a mosque committee or Quran school, can fundraise only with written permission from the Ministry of Religious Affairs and Endowments (or the equivalent religious affairs authority where it operates). It must also use a structure we approve, with named, verified people who are accountable for the money, and upload the permission letter with its application. A community group that is not registered can fundraise only through a structure we approve, in the same way. Neither may present itself as a registered body."}]}, {"kind": "h4", "id": "f-changing-your-fundraiser", "title": "(f) Changing your Fundraiser"}, {"kind": "p", "content": [{"t": "text", "v": "You can post small edits and updates at any time, as long as they do not change the facts we approved."}]}, {"kind": "p", "content": [{"t": "text", "v": "You must ask us to approve, before it takes effect, any change to: the purpose, target, currency or use of the money; the Organizer, representative, Beneficiary or Payout Account; the location or delivery arrangements; or any important claim. We hold payouts until we approve the change. You cannot hand your Fundraiser over to someone else without our written approval."}]}, {"kind": "p", "content": [{"t": "text", "v": "If the purpose of your Fundraiser changes, we will tell your existing Donors and offer them a refund for at least 14 days before money they have already given can be used for the new purpose. Posting an update alone is not enough."}]}, {"kind": "p", "content": [{"t": "text", "v": "If your Fundraiser raises more than 25% above its approved target, we may pause new Donations while we review it."}]}, {"kind": "h4", "id": "g-closing-a-fundraiser", "title": "(g) Closing a Fundraiser"}, {"kind": "p", "content": [{"t": "text", "v": "You can close your Fundraiser at any time. New Donations stop as soon as it closes."}]}, {"kind": "p", "content": [{"t": "text", "v": "When a Fundraiser closes, we check its balance and decide what happens to any money left:"}]}, {"kind": "table", "headers": [[{"t": "text", "v": "Situation"}], [{"t": "text", "v": "What happens"}]], "rows": [[[{"t": "text", "v": "The purpose is completed"}], [{"t": "text", "v": "The full balance is paid out to you (section 7.2)"}]], [[{"t": "text", "v": "The target was not reached, but the purpose is still possible"}], [{"t": "text", "v": "The money raised can be paid out for the approved purpose"}]], [[{"t": "text", "v": "The purpose is no longer possible, or the Fundraiser is cancelled"}], [{"t": "text", "v": "We refund the Donors, unless they agree to another use under section 6.1(f)"}]], [[{"t": "text", "v": "We suspect misuse"}], [{"t": "text", "v": "We freeze the money while we investigate (section 7.4)"}]]]}, {"kind": "p", "content": [{"t": "text", "v": "If an Organizer dies or can no longer act.", "m": ["bold"]}, {"t": "text", "v": " We freeze the Fundraiser. After verification, we may appoint the Beneficiary, their lawful representative, or the Organizer’s lawful successor to manage the remaining balance for the same purpose. If we cannot verify a suitable person within 90 days, we refund the Donors."}]}, {"kind": "p", "content": [{"t": "text", "v": "Closing a Fundraiser does not end your duty to deliver money already paid out to you and to show how it was used."}]}, {"kind": "h3", "id": "donors", "title": "6.2 Donors"}, {"kind": "h4", "id": "a-your-donation-is-a-gift", "title": "(a) Your Donation is a gift"}, {"kind": "p", "content": [{"t": "text", "v": "A Donation is a gift.", "m": ["bold"]}, {"t": "text", "v": " It is voluntary. It is not a purchase, loan, investment or deposit, and it does not give you ownership of, or control over, the Fundraiser or its money."}]}, {"kind": "p", "content": [{"t": "text", "v": "Use your own judgment.", "m": ["bold"]}, {"t": "text", "v": " Please read the Fundraiser carefully before you give, and ask the Organizer any questions through the Platform. Our review lowers the risk, but it cannot remove it."}]}, {"kind": "p", "content": [{"t": "text", "v": "Give only through HiilBox.", "m": ["bold"]}, {"t": "text", "v": " Please donate only through our checkout. Money sent to an Organizer any other way is not covered by these Terms or the HiilBox Guarantee."}]}, {"kind": "p", "content": [{"t": "text", "v": "Paying for your Donation.", "m": ["bold"]}, {"t": "text", "v": " Your Donation is voluntary and non-refundable. The only exceptions are the cases listed in section 7.5, such as fraud, technical errors or payments you did not authorize. When you donate, you confirm that you are allowed to use the wallet or card you pay with, and you authorize us and the Payment Gateway to collect the Donation, the fees and any Tip shown at checkout. Never use a stolen or borrowed payment method."}]}, {"kind": "h4", "id": "b-information-we-need-and-extra-checks", "title": "(b) Information we need and extra checks"}, {"kind": "p", "content": [{"t": "text", "v": "What we need from you.", "m": ["bold"]}, {"t": "text", "v": " To donate, you enter your name and email address in our checkout form. Your Payment Gateway handles all of your payment information, such as your mobile money number, PIN and card details. We never see or store it: we receive only the details you enter in our checkout form, the result of the payment and its payment reference. We also record the IP address and approximate location of your checkout."}]}, {"kind": "p", "content": [{"t": "text", "v": "Extra checks for larger amounts.", "m": ["bold"]}, {"t": "text", "v": " We add up your Donations across all Fundraisers in any 12-month period, in USD or the equivalent in SLSH:"}]}, {"kind": "table", "headers": [[{"t": "text", "v": "Level"}], [{"t": "text", "v": "When it applies"}], [{"t": "text", "v": "What we ask you for"}]], "rows": [[[{"t": "text", "v": "Basic"}], [{"t": "text", "v": "Below USD 10,000, unless an Enhanced trigger applies"}], [{"t": "text", "v": "Just your name and email"}]], [[{"t": "text", "v": "Enhanced"}], [{"t": "text", "v": "USD 10,000 or more, a politically exposed person, a high-risk location, or an unusual giving pattern"}], [{"t": "text", "v": "Your date of birth, address and a government identity document, plus where the money comes from and your relationship to the Organizer or Beneficiary, with approval from our Compliance Officer"}]]]}, {"kind": "p", "content": [{"t": "text", "v": "We may use lower amounts if the law, the Central Bank of Somaliland or a Payment Gateway requires it. If you do not give us what we ask for, we may decline or refund your Donation."}]}, {"kind": "h4", "id": "c-donation-reviews", "title": "(c) Donation reviews"}, {"kind": "p", "content": [{"t": "text", "v": "Donation reviews.", "m": ["bold"]}, {"t": "text", "v": " We review, and may delay or decline, Donations when one Donor gives more than 50% of a Fundraiser’s target, or makes more than 25 Donations in any 7 days. Tips do not count toward these limits. Please do not split Donations or use several accounts or payment methods to get around them."}]}, {"kind": "h4", "id": "d-showing-your-name", "title": "(d) Showing your name"}, {"kind": "p", "content": [{"t": "text", "v": "Showing your name.", "m": ["bold"]}, {"t": "text", "v": " Your name and Donation amount appear on the Fundraiser page, unless you choose to hide your name from the public. If you hide it, the Organizer will not see your name either, only the amount and any message. We still keep your details because the law requires it, and we may share them with the authorities where the law requires."}]}, {"kind": "h4", "id": "e-currency-and-receipts", "title": "(e) Currency and receipts"}, {"kind": "p", "content": [{"t": "text", "v": "Currency.", "m": ["bold"]}, {"t": "text", "v": " You can donate in US dollars (USD) or Somaliland shillings (SLSH), as shown at checkout. If we convert between the two, we use the rate shown at checkout. Your bank, card issuer or mobile money provider may charge its own fees, which we do not control."}]}, {"kind": "p", "content": [{"t": "text", "v": "Receipts.", "m": ["bold"]}, {"t": "text", "v": " We email you a receipt for every Donation, and you can see your Donation history in your Account. A receipt confirms that you paid. It does not confirm charitable status or tax relief, certify the Fundraiser, or guarantee how the money will be used."}]}, {"kind": "h4", "id": "f-zakat-and-other-religious-giving", "title": "(f) Zakat and other religious giving"}, {"kind": "p", "content": [{"t": "text", "v": "Zakat and other religious giving.", "m": ["bold"]}, {"t": "text", "v": " We do not decide whether a Fundraiser or Donation counts as zakat, sadaqah or another religious obligation. If this matters to you, please check with a qualified scholar or the Organizer before you give."}]}, {"kind": "h4", "id": "g-refunds", "title": "(g) Refunds"}, {"kind": "p", "content": [{"t": "text", "v": "Refunds.", "m": ["bold"]}, {"t": "text", "v": " Donations are final, except as explained in section 7.5 or where the law requires a refund."}]}, {"kind": "h3", "id": "tax-responsibilities", "title": "6.3 Tax responsibilities"}, {"kind": "p", "content": [{"t": "text", "v": "Organizers, Organizations and Beneficiaries are responsible for any tax that applies to money they receive through the Platform. We do not give tax advice."}]}, {"kind": "p", "content": [{"t": "text", "v": "Tax.", "m": ["bold"]}, {"t": "text", "v": " We cannot promise that your Donation is tax-deductible in Somaliland or any other country."}]}, {"kind": "h3", "id": "beneficiaries", "title": "6.4 Beneficiaries"}, {"kind": "p", "content": [{"t": "text", "v": "Protection for Beneficiaries.", "m": ["bold"]}, {"t": "text", "v": " If a Beneficiary believes the money raised for them has not reached them, they can report it to us. We will freeze the remaining balance while we investigate. After verifying the Beneficiary, we may make them (or their lawful representative) the Organizer for the remaining balance, under our Refund and Donor Protection Policy."}]}, {"kind": "p", "content": [{"t": "text", "v": "A Beneficiary can receive payouts directly only if we approve it under section 7.3."}]}, {"kind": "h3", "id": "messages-and-comments", "title": "6.5 Messages and comments"}, {"kind": "p", "content": [{"t": "text", "v": "Messages.", "m": ["bold"]}, {"t": "text", "v": " Any message you add to your Donation is public and must follow our Community Guidelines."}]}, {"kind": "p", "content": [{"t": "text", "v": "Please keep messages and comments respectful. We may remove any message or comment that breaks these Terms or our Community Guidelines."}]}]},
    {"id": "wallet-payouts-holds-refunds-and-chargebacks", "number": "7", "title": "Wallet, Payouts, Holds, Refunds and Chargebacks", "fullTitle": "7. Wallet, Payouts, Holds, Refunds and Chargebacks", "subheadings": [{"id": "your-hiilbox-wallet", "title": "7.1 Your HiilBox Wallet"}, {"id": "payouts", "title": "7.2 Payouts"}, {"id": "paying-a-beneficiary-directly", "title": "7.3 Paying a Beneficiary directly"}, {"id": "payout-holds", "title": "7.4 Payout holds"}, {"id": "refunds-and-the-hiilbox-guarantee", "title": "7.5 Refunds and the HiilBox Guarantee"}, {"id": "chargebacks", "title": "7.6 Chargebacks"}, {"id": "unclaimed-money", "title": "7.7 Unclaimed money"}], "blocks": [{"kind": "h3", "id": "your-hiilbox-wallet", "title": "7.1 Your HiilBox Wallet"}, {"kind": "p", "content": [{"t": "text", "v": "What your Fundraiser shows.", "m": ["bold"]}, {"t": "text", "v": " Your Fundraiser dashboard shows:"}]}, {"kind": "list", "ordered": false, "items": [[{"t": "text", "v": "Total Donations received:", "m": ["bold"]}, {"t": "text", "v": " everything Donors have given to your Fundraiser;"}], [{"t": "text", "v": "Fees:", "m": ["bold"]}, {"t": "text", "v": " the HiilBox platform fee and the payment gateway fee (section 11); and"}], [{"t": "text", "v": "Net Donations:", "m": ["bold"]}, {"t": "text", "v": " the total Donations received minus the platform fee and the gateway fee."}]]}, {"kind": "p", "content": [{"t": "text", "v": "Your payout is based on the net amount, after any refunds, chargebacks or holds. Tips to HiilBox are never part of these totals."}]}, {"kind": "p", "content": [{"t": "text", "v": "Your HiilBox Wallet.", "m": ["bold"]}, {"t": "text", "v": " Every verified Organizer, and every Beneficiary we approve to receive payouts under section 7.3, has a HiilBox Wallet in their Account. Your Wallet shows the Donations received for your Fundraisers, fees and other deductions, refunds, chargebacks, holds, payout requests and your payout history. Tips to HiilBox never appear in your Wallet."}]}, {"kind": "p", "content": [{"t": "text", "v": "What your Wallet is.", "m": ["bold"]}, {"t": "text", "v": " Your Wallet balance is a record of the money we hold for your Fundraisers in the accounts described in section 5.3. Your Wallet is not a bank account, deposit, electronic money or stored-value account. It earns no interest and is not insured by any government or bank."}]}, {"kind": "p", "content": [{"t": "text", "v": "What you can use your Wallet for.", "m": ["bold"]}, {"t": "text", "v": " You can use your Wallet only to follow your Fundraisers’ Donations and to withdraw available money to your own verified Payout Account. You cannot add your own money to it, send money from it to another person, pay for anything with it, or move money between Fundraisers."}]}, {"kind": "p", "content": [{"t": "text", "v": "Your Wallet balances.", "m": ["bold"]}, {"t": "text", "v": " Your Wallet shows three kinds of balance:"}]}, {"kind": "table", "headers": [[{"t": "text", "v": "Balance"}], [{"t": "text", "v": "What it means"}], [{"t": "text", "v": "Can you withdraw it?"}]], "rows": [[[{"t": "text", "v": "Pending"}], [{"t": "text", "v": "Donations made while your Fundraiser is still running, or not yet received and checked by us"}], [{"t": "text", "v": "Not yet"}]], [[{"t": "text", "v": "Available"}], [{"t": "text", "v": "The full balance of a completed Fundraiser, after fees, refunds and chargebacks"}], [{"t": "text", "v": "Yes, under section 7.2"}]], [[{"t": "text", "v": "Restricted"}], [{"t": "text", "v": "Held because of a legal or compliance issue (section 7.4)"}], [{"t": "text", "v": "Not until it is released"}]]]}, {"kind": "p", "content": [{"t": "text", "v": "A balance in your Wallet does not always mean you can withdraw it straight away."}]}, {"kind": "h3", "id": "payouts", "title": "7.2 Payouts"}, {"kind": "p", "content": [{"t": "text", "v": "Who we pay.", "m": ["bold"]}, {"t": "text", "v": " We pay only into the verified Organizer’s own Payout Account, the Organization’s own account for an Organization Fundraiser, or a Beneficiary we have approved under section 7.3. The name on the receiving account must match the verified name. If it does not, we stop the payout until the difference is resolved."}]}, {"kind": "p", "content": [{"t": "text", "v": "Before your first payout.", "m": ["bold"]}, {"t": "text", "v": " You must have completed the identity checks in section 6.1(a), and we check your name against sanctions lists and lists of politically exposed persons."}]}, {"kind": "p", "content": [{"t": "text", "v": "Changing your Payout Account.", "m": ["bold"]}, {"t": "text", "v": " We check any new or changed Payout Account with you through a contact you have already verified. For your security, we wait 48 hours before sending money to a new account."}]}, {"kind": "p", "content": [{"t": "text", "v": "One full payout when your Fundraiser is completed.", "m": ["bold"]}, {"t": "text", "v": " Your Fundraiser is completed when it reaches its end date, or when you or we close it. We then pay you the full balance in one payout: all Donations we have received from the Payment Gateways, after fees, refunds and chargebacks. There is no minimum payout amount. We do not keep a Fundraiser’s money after it is completed, unless a legal or compliance issue requires us to hold it (section 7.4)."}]}, {"kind": "p", "content": [{"t": "text", "v": "Withdrawing your money.", "m": ["bold"]}, {"t": "text", "v": " You request a payout of your Available balance from your HiilBox Wallet. Your Account must be active and verified, your Payout Account details correct, and your Fundraiser information up to date. We send payouts, in USD or SLSH as you choose, to:"}]}, {"kind": "list", "ordered": false, "items": [[{"t": "text", "v": "a local mobile money wallet registered in your own verified name; or"}], [{"t": "text", "v": "a local bank account in your own verified name."}]]}, {"kind": "p", "content": [{"t": "text", "v": "We do not send payouts to foreign bank accounts, international cards or overseas wallets."}]}, {"kind": "p", "content": [{"t": "text", "v": "If required checks are not finished, we may delay or decline a withdrawal request, and we will tell you what we need."}]}, {"kind": "p", "content": [{"t": "text", "v": "When you get paid.", "m": ["bold"]}, {"t": "text", "v": " Once your Fundraiser is completed and all checks are done, we normally send your payout within 2 to 5 working days of your request. A payout above USD 10,000, or a first payout above USD 2,000 to a newly verified account, needs extra senior approval and may take longer. For urgent cases, such as medical emergencies, funerals and disaster relief, we review payout requests first when all the required evidence is in place, but we never skip the required checks."}]}, {"kind": "h3", "id": "paying-a-beneficiary-directly", "title": "7.3 Paying a Beneficiary directly"}, {"kind": "p", "content": [{"t": "text", "v": "Paying a Beneficiary directly.", "m": ["bold"]}, {"t": "text", "v": " If you are raising money for someone else, you can ask us to pay all or part of the money directly to the Beneficiary. We will do this only if:"}]}, {"kind": "list", "ordered": true, "items": [[{"t": "text", "v": "the Beneficiary, or for a child or someone who cannot manage their own affairs their lawful representative, has passed the same identity checks as an Organizer (section 6.1(a)) and our sanctions checks;"}], [{"t": "text", "v": "the Beneficiary has agreed and has a Payout Account in their own name; and"}], [{"t": "text", "v": "we have approved the change under section 6.1(f)."}]]}, {"kind": "p", "content": [{"t": "text", "v": "Once we approve it, the Beneficiary gets their own HiilBox Wallet and requests payouts under section 7.2. You remain responsible for posting updates and for proof of how the money is used. We still never pay hospitals, schools, suppliers or other third parties."}]}, {"kind": "h3", "id": "payout-holds", "title": "7.4 Payout holds"}, {"kind": "p", "content": [{"t": "text", "v": "We may delay or hold a payout, stop new Donations, or freeze a Fundraiser or HiilBox Wallet if:"}]}, {"kind": "list", "ordered": false, "items": [[{"t": "text", "v": "we need more information to verify a person, account, purpose or claim;"}], [{"t": "text", "v": "we receive a complaint, or evidence of fraud, misuse or someone taking over an Account;"}], [{"t": "text", "v": "the Fundraiser may break these Terms, our policies or the law;"}], [{"t": "text", "v": "a sanctions, anti-money laundering or counter-terrorist financing review is open;"}], [{"t": "text", "v": "a court, regulator, the Financial Intelligence Unit or the police require it;"}], [{"t": "text", "v": "a Payment Gateway requires it, or we cannot confirm a payment because of a system problem."}]]}, {"kind": "p", "content": [{"t": "text", "v": "We will tell you about a hold and what we need, unless the law does not allow us to. While money is on hold, it stays in the Fundraiser’s record. Once the matter is resolved, we release it, refund it or deal with it as the law requires."}]}, {"kind": "h3", "id": "refunds-and-the-hiilbox-guarantee", "title": "7.5 Refunds and the HiilBox Guarantee"}, {"kind": "p", "content": [{"t": "text", "v": "When we refund a Donation.", "m": ["bold"]}, {"t": "text", "v": " We refund a Donation when:"}]}, {"kind": "list", "ordered": false, "items": [[{"t": "text", "v": "it was made by mistake and reported to us within 48 hours, before it was paid out;"}], [{"t": "text", "v": "a technical error caused it;"}], [{"t": "text", "v": "the payer did not authorize the payment;"}], [{"t": "text", "v": "the Fundraiser is removed or cancelled before payout;"}], [{"t": "text", "v": "the Donor does not complete the checks in section 6.2(b);"}], [{"t": "text", "v": "the purpose changes and the Donor asks for a refund (section 6.1(f)); or"}], [{"t": "text", "v": "the money is unclaimed (section 7.7)."}]]}, {"kind": "p", "content": [{"t": "text", "v": "The HiilBox Guarantee.", "m": ["bold"]}, {"t": "text", "v": " If we find that a Fundraiser was fraudulent, that the money was not used for the approved purpose, or that an Organizer did not pass the money to the named Beneficiary, we will refund each eligible Donor up to the full amount of their Donation and Tip. You must claim within 12 months of your Donation. The Guarantee is our own promise, funded by HiilBox. It is not insurance."}]}, {"kind": "p", "content": [{"t": "text", "v": "What the Guarantee does not cover.", "m": ["bold"]}, {"t": "text", "v": " The Guarantee does not cover: money given outside the Platform; Donations to your own Fundraiser; Donations reversed by a chargeback; anyone involved in the misuse; disagreement with how a properly run Fundraiser spent its money; Donors who refused lawful identity checks; or false or repeated claims."}]}, {"kind": "p", "content": [{"t": "text", "v": "How we pay refunds.", "m": ["bold"]}, {"t": "text", "v": " We refund to the original wallet or card, in the original currency. Refunds of card Donations are processed by our card gateway partner, SifaloPay, back to the original card. How long the money takes to reach your card depends on SifaloPay and your card issuer. We never refund to another person’s account. If the original route is no longer available, we agree another route with you only after confirming that you are the original payer. We start approved refunds within 10 working days."}]}, {"kind": "p", "content": [{"t": "text", "v": "Money on hold.", "m": ["bold"]}, {"t": "text", "v": " We cannot refund money that is frozen by law or under investigation until we are lawfully allowed to."}]}, {"kind": "h3", "id": "chargebacks", "title": "7.6 Chargebacks"}, {"kind": "p", "content": [{"t": "text", "v": "Chargebacks on card Donations are handled by SifaloPay, our card gateway partner, together with the Donor’s card issuer. SifaloPay decides whether a chargeback is accepted, under the card scheme rules, and we follow its decision. We give SifaloPay the information it needs about the Donation and the Fundraiser. If a card Donation is reversed by a chargeback, we may take the amount and any chargeback fee SifaloPay charges from the Fundraiser’s balance. If the chargeback happened because the Organizer broke these Terms, the Organizer must repay any shortfall. We never charge one Fundraiser for another Fundraiser’s chargeback."}]}, {"kind": "p", "content": [{"t": "text", "v": "If you are a Donor with a problem, please contact us before you file a chargeback with your bank, because we may be able to solve it faster. If you file a chargeback, you cannot also claim under the HiilBox Guarantee for the same Donation. A false or bad-faith chargeback may lead us to limit your Account."}]}, {"kind": "h3", "id": "unclaimed-money", "title": "7.7 Unclaimed money"}, {"kind": "p", "content": [{"t": "text", "v": "If an Organizer does not request a payout within 180 days after the Fundraiser is completed, after at least 3 reminders from us, we refund the Donors. We never keep unclaimed money or give it to another cause."}]}]},
    {"id": "prohibited-fundraisers", "number": "8", "title": "Prohibited Fundraisers", "fullTitle": "8. Prohibited Fundraisers", "subheadings": [{"id": "fundraisers-that-are-not-allowed", "title": "8.1 Fundraisers that are not allowed"}, {"id": "fundraisers-that-need-our-special-approval", "title": "8.2 Fundraisers that need our special approval"}, {"id": "other-fundraisers-we-may-refuse", "title": "8.3 Other Fundraisers we may refuse"}], "blocks": [{"kind": "h3", "id": "fundraisers-that-are-not-allowed", "title": "8.1 Fundraisers that are not allowed"}, {"kind": "p", "content": [{"t": "text", "v": "Not allowed.", "m": ["bold"]}, {"t": "text", "v": " You cannot use HiilBox to raise money for, or in connection with:"}]}, {"kind": "list", "ordered": true, "items": [[{"t": "text", "v": "anything illegal under local law or where the money will be used;"}], [{"t": "text", "v": "terrorism, violent extremism, militias, armed groups or security operations, or any person or group on a sanctions list;"}], [{"t": "text", "v": "weapons, ammunition, explosives or military equipment;"}], [{"t": "text", "v": "illegal drugs or controlled substances, or khat for resale;"}], [{"t": "text", "v": "violence, hatred, harassment or discrimination, including by clan, religion, ethnicity, gender or disability;"}], [{"t": "text", "v": "ransom, extortion or bribes; or blood money (diya or mag) that would settle, influence or reward ongoing criminal proceedings;"}], [{"t": "text", "v": "human trafficking, people smuggling or irregular migration journeys (tahriib);"}], [{"t": "text", "v": "sexual services or content, or anything that exploits children;"}], [{"t": "text", "v": "gambling, betting, lotteries, raffles or prize draws;"}], [{"t": "text", "v": "loans, investments, savings or pyramid schemes, interest, cryptocurrency, currency exchange, money transfer services, or any promise of a financial return;"}], [{"t": "text", "v": "selling goods or services;"}], [{"t": "text", "v": "political parties, candidates, election campaigns or political lobbying;"}], [{"t": "text", "v": "hiding where money comes from or where it goes, or collecting for an undisclosed person, another platform or another fundraiser;"}], [{"t": "text", "v": "false, exaggerated or copied appeals, including fake illness or emergencies and altered documents;"}], [{"t": "text", "v": "content that is unlawful under local law, including content that unlawfully offends Islam, or that is defamatory."}]]}, {"kind": "h3", "id": "fundraisers-that-need-our-special-approval", "title": "8.2 Fundraisers that need our special approval"}, {"kind": "p", "content": [{"t": "text", "v": "Allowed only with our special approval.", "m": ["bold"]}, {"t": "text", "v": " These Fundraisers need approval from our Compliance Officer after extra checks: causes or Beneficiaries in Somalia; clan obligations or collective compensation (mag or diya) with no pending criminal case; relief in conflict-affected areas; Fundraisers for children; medical treatment abroad; targets above USD 25,000; Fundraisers involving politically exposed persons; small business or livelihood projects that offer no reward; and civil legal costs."}]}, {"kind": "h3", "id": "other-fundraisers-we-may-refuse", "title": "8.3 Other Fundraisers we may refuse"}, {"kind": "p", "content": [{"t": "text", "v": "We may also refuse any other Fundraiser that we reasonably believe is too risky or harmful. You can find the full lists in our Prohibited Campaigns and Acceptable Use Policy."}]}]},
    {"id": "prohibited-user-conduct", "number": "9", "title": "Prohibited User Conduct", "fullTitle": "9. Prohibited User Conduct", "subheadings": [], "blocks": [{"kind": "p", "content": [{"t": "text", "v": "When you use the Platform, please do not:"}]}, {"kind": "list", "ordered": false, "items": [[{"t": "text", "v": "post false or misleading content, content that breaks someone else’s rights, or harmful code;"}], [{"t": "text", "v": "donate to your own Fundraiser to make it look more popular;"}], [{"t": "text", "v": "pay with a wallet or card that is not yours, unless you are allowed to use it;"}], [{"t": "text", "v": "ask us to pay anyone other than the verified Organizer, Organization or approved Beneficiary;"}], [{"t": "text", "v": "ask Donors to send money to you directly outside the Platform;"}], [{"t": "text", "v": "send spam, or collect other people’s personal information;"}], [{"t": "text", "v": "use bots, scrapers, fake accounts or automated tools, or try to hack, overload or get around our security, verification or payment controls;"}], [{"t": "text", "v": "copy or mine content or data from the Platform, including to train artificial intelligence, without our written permission;"}], [{"t": "text", "v": "harass, threaten or abuse other users or our staff."}]]}, {"kind": "p", "content": [{"t": "text", "v": "Please also follow our Community Guidelines."}]}]},
    {"id": "content-moderation-and-reporting-fundraisers", "number": "10", "title": "Content Moderation and Reporting Fundraisers", "fullTitle": "10. Content Moderation and Reporting Fundraisers", "subheadings": [], "blocks": [{"kind": "p", "content": [{"t": "text", "v": "Anyone can report a Fundraiser, comment or user through the Report link on the page or by writing to "}, {"t": "link", "v": "support@hiilbox.com", "href": "mailto:support@hiilbox.com"}, {"t": "text", "v": ". You can report anonymously."}]}, {"kind": "p", "content": [{"t": "text", "v": "We review reports using people and automated tools. Automated tools may flag content, but a person always decides on any action that affects your Account or your money."}]}, {"kind": "p", "content": [{"t": "text", "v": "We may remove content, pause a Fundraiser or take other steps under section 16. You can ask us to look at our decision again under section 19."}]}]},
    {"id": "fees", "number": "11", "title": "Fees", "fullTitle": "11. Fees", "subheadings": [], "blocks": [{"kind": "p", "content": [{"t": "text", "v": "Starting and running a Fundraiser is free. The fees below are taken from each Donation and shown at checkout before the Donor confirms. You can find full details at "}, {"t": "link", "v": "hiilbox.com/pricing", "href": "/pricing"}, {"t": "text", "v": "."}]}, {"kind": "table", "headers": [[{"t": "text", "v": "Fee"}], [{"t": "text", "v": "Mobile money"}], [{"t": "text", "v": "Cards"}]], "rows": [[[{"t": "text", "v": "HiilBox platform fee"}], [{"t": "text", "v": "2.9%"}], [{"t": "text", "v": "1%"}]], [[{"t": "text", "v": "Payment gateway fee (charged by the Payment Gateway)"}], [{"t": "text", "v": "1%"}], [{"t": "text", "v": "5% (SifaloPay)"}]], [[{"t": "text", "v": "Total taken from each Donation", "m": ["bold"]}], [{"t": "text", "v": "3.9%", "m": ["bold"]}], [{"t": "text", "v": "6%", "m": ["bold"]}]], [[{"t": "text", "v": "Optional Tip to HiilBox (paid by the Donor on top of the Donation)"}], [{"t": "text", "v": "Any amount, including zero"}], [{"t": "text", "v": "Any amount, including zero"}]]]}, {"kind": "p", "content": [{"t": "text", "v": "A Tip is always optional, and you can change it to zero at checkout. A Tip never goes to the Fundraiser and never counts toward its target."}]}, {"kind": "p", "content": [{"t": "text", "v": "Payment gateway fees are passed on at the cost the Payment Gateway charges us. The provider that receives your payout may charge its own fee."}]}, {"kind": "p", "content": [{"t": "text", "v": "We will give you at least 30 days’ notice before raising a fee. A new fee never applies to a Donation that has already been made."}]}]},
    {"id": "intellectual-property-content-ownership-and-licences", "number": "12", "title": "Intellectual Property, Content Ownership and Licences", "fullTitle": "12. Intellectual Property, Content Ownership and Licences", "subheadings": [{"id": "what-belongs-to-hiilbox", "title": "12.1 What belongs to HiilBox"}, {"id": "your-content-and-the-permission-you-give-us", "title": "12.2 Your content and the permission you give us"}, {"id": "ideas-and-feedback", "title": "12.3 Ideas and feedback"}, {"id": "copyright-and-trademark-complaints", "title": "12.4 Copyright and trademark complaints"}], "blocks": [{"kind": "h3", "id": "what-belongs-to-hiilbox", "title": "12.1 What belongs to HiilBox"}, {"kind": "p", "content": [{"t": "text", "v": "The HiilBox name, logo, design and software belong to us or the companies we license them from. Please do not use them without our written permission, except to share a link to a Fundraiser."}]}, {"kind": "h3", "id": "your-content-and-the-permission-you-give-us", "title": "12.2 Your content and the permission you give us"}, {"kind": "p", "content": [{"t": "text", "v": "You own what you post. By posting it, you give us a worldwide, free, non-exclusive permission to host, copy, display, translate, adapt and share it so we can run, promote and improve the Platform, including on social media."}]}, {"kind": "p", "content": [{"t": "text", "v": "This permission continues for content already shared after you close your Account, but we will stop new uses of a removed Fundraiser within a reasonable time."}]}, {"kind": "p", "content": [{"t": "text", "v": "You confirm that you have the right to post your content, and that everyone shown in it, or their parent or guardian, has agreed. Where our systems allow, we remove location data from the photos you upload."}]}, {"kind": "h3", "id": "ideas-and-feedback", "title": "12.3 Ideas and feedback"}, {"kind": "p", "content": [{"t": "text", "v": "If you send us ideas or feedback about the Platform, we may use them without paying you or owing you anything."}]}, {"kind": "h3", "id": "copyright-and-trademark-complaints", "title": "12.4 Copyright and trademark complaints"}, {"kind": "p", "content": [{"t": "text", "v": "If you believe content on the Platform breaks your copyright or other rights, write to "}, {"t": "link", "v": "support@hiilbox.com", "href": "mailto:support@hiilbox.com"}, {"t": "text", "v": " with: your contact details; the work you own; a link to the content; why you believe it breaks your rights; and a statement that your notice is accurate."}]}, {"kind": "p", "content": [{"t": "text", "v": "We will review your notice promptly and may remove or limit the content. We will tell the person who posted it, and they can send a counter-notice explaining why the content is lawful. We may restore content after a valid counter-notice."}]}, {"kind": "p", "content": [{"t": "text", "v": "We close the Accounts of people who repeatedly break others’ rights."}]}]},
    {"id": "data-privacy", "number": "13", "title": "Data Privacy", "fullTitle": "13. Data Privacy", "subheadings": [{"id": "our-privacy-policy", "title": "13.1 Our Privacy Policy"}, {"id": "how-long-we-keep-records", "title": "13.2 How long we keep records"}, {"id": "what-other-people-can-see", "title": "13.3 What other people can see"}, {"id": "cookies", "title": "13.4 Cookies"}], "blocks": [{"kind": "h3", "id": "our-privacy-policy", "title": "13.1 Our Privacy Policy"}, {"kind": "p", "content": [{"t": "text", "v": "Our Privacy Policy explains how we collect, use, share and protect your personal data. It forms part of these Terms. If these Terms and the Privacy Policy say different things about personal data, the Privacy Policy applies."}]}, {"kind": "h3", "id": "how-long-we-keep-records", "title": "13.2 How long we keep records"}, {"kind": "p", "content": [{"t": "text", "v": "We keep identity, payment and Fundraiser records for at least five years after the relationship or payment ends, as the law requires, even if you close your Account."}]}, {"kind": "h3", "id": "what-other-people-can-see", "title": "13.3 What other people can see"}, {"kind": "p", "content": [{"t": "text", "v": "Fundraiser pages, updates, the Organizer’s name, comments and Donation amounts are public. Donor names are public unless the Donor hides them (section 6.2(d)). Identity documents and the evidence you give us during review are never published."}]}, {"kind": "h3", "id": "cookies", "title": "13.4 Cookies"}, {"kind": "p", "content": [{"t": "text", "v": "Our Cookie Policy explains the cookies and similar tools we use on the Platform and how you can control them."}]}]},
    {"id": "anti-money-laundering-sanctions-and-reporting", "number": "14", "title": "Anti-Money Laundering, Sanctions and Reporting", "fullTitle": "14. Anti-Money Laundering, Sanctions and Reporting", "subheadings": [], "blocks": [{"kind": "p", "content": [{"t": "text", "v": "14.1 We follow Somaliland’s Anti-Money Laundering Law No. 87/2019, the instructions of the Central Bank of Somaliland and its Financial Intelligence Unit, and the international standards of the Financial Action Task Force (FATF)."}]}, {"kind": "p", "content": [{"t": "text", "v": "14.2 To meet these duties, we may verify your identity, check users and payments against sanctions lists and lists of politically exposed persons, monitor Donations and payouts, ask where money comes from, and refuse, hold or return any Donation or payout."}]}, {"kind": "p", "content": [{"t": "text", "v": "14.3 We treat payments linked to Somalia, including wallets registered there, as cross-border payments and may carry out extra checks on them."}]}, {"kind": "p", "content": [{"t": "text", "v": "14.4 We must report suspicious activity to the Financial Intelligence Unit of the Central Bank of Somaliland, and the law may require us to delay a payment after a report. The law also forbids us from telling anyone that a report has been made or that an investigation is under way. This means we cannot always explain a hold, a refusal or the closing of an Account."}]}, {"kind": "p", "content": [{"t": "text", "v": "14.5 If you are an Organizer, you must not accept, and must report to us, any Donation you believe comes from crime or from a sanctioned person."}]}]},
    {"id": "third-party-services", "number": "15", "title": "Third Party Services", "fullTitle": "15. Third Party Services", "subheadings": [], "blocks": [{"kind": "p", "content": [{"t": "text", "v": "The Platform relies on services run by other companies, such as Payment Gateways, mobile networks, identity verification providers, app stores and social media. We choose them carefully but we do not control them."}]}]},
    {"id": "suspension-or-termination-of-accounts", "number": "16", "title": "Suspension or Termination of Accounts", "fullTitle": "16. Suspension or Termination of Accounts", "subheadings": [], "blocks": [{"kind": "p", "content": [{"t": "text", "v": "You can close your Account at any time. Closing it does not end duties you already have, such as delivering money and showing how it was spent."}]}, {"kind": "p", "content": [{"t": "text", "v": "We may remove content, pause or remove a Fundraiser, hold payouts, refund Donors, or limit, suspend or close an Account if we reasonably believe that you have broken these Terms or the law, that there is a risk of harm or fraud, or if a Payment Gateway or authority requires it. We will act in proportion to the problem."}]}, {"kind": "p", "content": [{"t": "text", "v": "We will tell you what we did and why, unless the law does not allow us to (section 14.4). You can ask us to look at our decision again under section 19."}]}, {"kind": "p", "content": [{"t": "text", "v": "We may report suspected crimes to the police and to the Financial Intelligence Unit of the Central Bank of Somaliland."}]}]},
    {"id": "disclaimers-and-limitations-of-liability", "number": "17", "title": "Disclaimers and Limitations of Liability", "fullTitle": "17. Disclaimers and Limitations of Liability", "subheadings": [{"id": "what-we-cannot-promise", "title": "17.1 What we cannot promise"}, {"id": "limits-on-our-responsibility", "title": "17.2 Limits on our responsibility"}], "blocks": [{"kind": "h3", "id": "what-we-cannot-promise", "title": "17.1 What we cannot promise"}, {"kind": "p", "content": [{"t": "text", "v": "As far as the law allows, we provide the Platform “as is” and “as available”. We cannot promise that the Platform will always be available or free of errors, that any Fundraiser is truthful, or that any Fundraiser will succeed. Nothing on the Platform is legal, medical, tax, financial or religious advice."}]}, {"kind": "h3", "id": "limits-on-our-responsibility", "title": "17.2 Limits on our responsibility"}, {"kind": "p", "content": [{"t": "text", "v": "As far as the law allows, HiilBox and its directors, staff and partners are not responsible for indirect or consequential losses, lost profits or lost data, or for harm caused by Organizers, Beneficiaries, Donors or Payment Gateways."}]}, {"kind": "p", "content": [{"t": "text", "v": "Our total responsibility to you for all claims is limited to the fees and Tips you paid us in the 6 months before the claim. This limit does not reduce any refund we owe you under section 7.5, or any balance we owe you as an Organizer."}]}, {"kind": "p", "content": [{"t": "text", "v": "Nothing in these Terms limits our responsibility for fraud, for death or injury caused by negligence, or for anything else that cannot be limited under the law of Somaliland."}]}]},
    {"id": "indemnity", "number": "18", "title": "Indemnity", "fullTitle": "18. Indemnity", "subheadings": [], "blocks": [{"kind": "p", "content": [{"t": "text", "v": "If someone brings a claim against us, or we face losses, fines or reasonable legal costs, because of your Fundraiser, your content, your misuse of money or your breach of these Terms or the law, you agree to cover them. We will tell you promptly about any such claim and let you take part in our defence."}]}]},
    {"id": "complaints-and-dispute-resolution", "number": "19", "title": "Complaints and Dispute Resolution", "fullTitle": "19. Complaints and Dispute Resolution", "subheadings": [{"id": "talk-to-us-first", "title": "19.1 Talk to us first"}, {"id": "mediation", "title": "19.2 Mediation"}, {"id": "courts", "title": "19.3 Courts"}, {"id": "disputes-with-other-users", "title": "19.4 Disputes with other users"}, {"id": "time-limit-for-claims", "title": "19.5 Time limit for claims"}, {"id": "if-you-live-outside-somaliland", "title": "19.6 If you live outside Somaliland"}], "blocks": [{"kind": "h3", "id": "talk-to-us-first", "title": "19.1 Talk to us first"}, {"kind": "p", "content": [{"t": "text", "v": "Contact us at "}, {"t": "link", "v": "support@hiilbox.com", "href": "mailto:support@hiilbox.com"}, {"t": "text", "v": ". We will acknowledge your complaint within 2 working days and aim to resolve it within 30 days, under our Complaints, Disputes and Reporting Policy. You can ask for any decision about your Fundraiser, Donation or Account to be reviewed by someone who was not involved in the first decision."}]}, {"kind": "h3", "id": "mediation", "title": "19.2 Mediation"}, {"kind": "p", "content": [{"t": "text", "v": "If we cannot resolve a dispute together, either of us can refer it to mediation in Hargeisa, with a mediator we both agree on."}]}, {"kind": "h3", "id": "courts", "title": "19.3 Courts"}, {"kind": "p", "content": [{"t": "text", "v": "If mediation does not resolve the dispute within 60 days, the competent courts in Hargeisa, Republic of Somaliland, will decide it."}]}, {"kind": "h3", "id": "disputes-with-other-users", "title": "19.4 Disputes with other users"}, {"kind": "p", "content": [{"t": "text", "v": "Disputes between Donors, Organizers and Beneficiaries are mainly for them to resolve. We may help, and we act on reports of misuse under sections 6.4 and 7.5, but we do not have to take sides."}]}, {"kind": "h3", "id": "time-limit-for-claims", "title": "19.5 Time limit for claims"}, {"kind": "p", "content": [{"t": "text", "v": "Any claim against us must be brought within one year of the events it is about, unless the law allows more time."}]}, {"kind": "h3", "id": "if-you-live-outside-somaliland", "title": "19.6 If you live outside Somaliland"}, {"kind": "p", "content": [{"t": "text", "v": "If the consumer or data protection laws of your country give you rights that cannot be removed by an agreement, you keep those rights."}]}]},
    {"id": "changes-to-these-terms", "number": "20", "title": "Changes to these Terms", "fullTitle": "20. Changes to these Terms", "subheadings": [], "blocks": [{"kind": "p", "content": [{"t": "text", "v": "We may update these Terms when the law, the Platform or our services change. We will publish the new version with its date. For important changes, we will tell you by email, SMS or in-app message at least 30 days before they take effect, unless the law requires a change sooner. If you do not accept the changes, you can close your Account before they take effect, and we will close your Fundraisers under section 6.1(g)."}]}]},
    {"id": "general-terms", "number": "21", "title": "General Terms", "fullTitle": "21. General Terms", "subheadings": [], "blocks": [{"kind": "p", "content": [{"t": "text", "v": "21.1 "}, {"t": "text", "v": "Which law applies.", "m": ["bold"]}, {"t": "text", "v": " These Terms are governed by the laws of the Republic of Somaliland, including the Anti-Money Laundering Law No. 87/2019, the Money Transfer Businesses Law No. 86/2019, the Central Bank Law and its regulations, and, where Organizations are involved, the NGO Law."}]}, {"kind": "p", "content": [{"t": "text", "v": "21.2 "}, {"t": "text", "v": "The whole agreement.", "m": ["bold"]}, {"t": "text", "v": " These Terms, "}, {"t": "link", "v": "our Privacy Policy", "href": "/privacy-policy"}, {"t": "text", "v": " and these HiilBox policies make up the whole agreement between you and us about the Platform: Fees and Pricing; Refund and Donor Protection; Prohibited Campaigns and Acceptable Use; Fund Withdrawal and Payout; Cookie Policy; Community Guidelines and Moderation; Beneficiary and Organization Terms; and Complaints, Disputes and Reporting. If a policy says something different from these Terms, these Terms apply."}]}, {"kind": "p", "content": [{"t": "text", "v": "21.3 "}, {"t": "text", "v": "Events outside our control.", "m": ["bold"]}, {"t": "text", "v": " We are not responsible for delays or failures caused by events we cannot reasonably control, such as network or power cuts, Payment Gateway failures, natural disasters, conflict or government action. We will tell you and get back to normal as soon as we reasonably can."}]}, {"kind": "p", "content": [{"t": "text", "v": "21.4 "}, {"t": "text", "v": "Notices.", "m": ["bold"]}, {"t": "text", "v": " We send notices to the email address or phone number on your Account. You can send notices to us at "}, {"t": "link", "v": "support@hiilbox.com", "href": "mailto:support@hiilbox.com"}, {"t": "text", "v": "."}]}, {"kind": "p", "content": [{"t": "text", "v": "21.5 "}, {"t": "text", "v": "If part of these Terms is invalid.", "m": ["bold"]}, {"t": "text", "v": " If a court finds any part of these Terms unenforceable, the rest stays in force."}]}, {"kind": "p", "content": [{"t": "text", "v": "21.6 "}, {"t": "text", "v": "Transfer.", "m": ["bold"]}, {"t": "text", "v": " We may transfer these Terms to a company that takes over our business, and we will tell you if we do. You cannot transfer them without our written consent."}]}, {"kind": "p", "content": [{"t": "text", "v": "21.7 "}, {"t": "text", "v": "No waiver.", "m": ["bold"]}, {"t": "text", "v": " If we do not enforce a right straight away, we can still enforce it later."}]}, {"kind": "p", "content": [{"t": "text", "v": "21.8 "}, {"t": "text", "v": "What continues after your Account closes.", "m": ["bold"]}, {"t": "text", "v": " The sections on delivering and accounting for money, refunds, records, content permissions, limits on responsibility, your responsibility to us and disputes continue after your Account closes."}]}, {"kind": "p", "content": [{"t": "text", "v": "21.9 "}, {"t": "text", "v": "Contact us.", "m": ["bold"]}, {"t": "text", "v": " HiilBox LTD, Republic of Somaliland. Email: "}, {"t": "link", "v": "support@hiilbox.com", "href": "mailto:support@hiilbox.com"}, {"t": "text", "v": ". Website: hiilbox.com."}]}, {"kind": "p", "content": [{"t": "text", "v": "Thank you for using HiilBox to help others.", "m": ["italic"]}]}]}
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

export default function TermsAndConditionsPage() {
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