import { Calendar } from "lucide-react";

export const metadata = {
  title: "Privacy Policy | Aura",
  description: "Read the Aura Privacy Policy. Learn about our data collection practices, user rights, and security standards.",
};

export default function PrivacyPage() {
  return (
    <div className="space-y-8 max-w-3xl mx-auto">
      {/* Page Title */}
      <div className="space-y-3 border-b border-border pb-6">
        <h1 className="text-3xl font-extrabold tracking-tight">Privacy Policy</h1>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Calendar className="h-3.5 w-3.5" />
          <span>Last Updated: June 3, 2026</span>
        </div>
      </div>

      <p className="text-sm text-muted-foreground leading-relaxed">
        Aura (&quot;we,&quot; &quot;our,&quot; or &quot;us&quot;) operates the website located at <a href="https://aura-beam.vercel.app" className="text-primary hover:underline">https://aura-beam.vercel.app</a> (the &quot;Service&quot;). This Privacy Policy explains what information we collect, how we use it, who helps us process it, and how you can ask us to access, correct, export, or delete your data.
      </p>

      {/* Policy Content */}
      <div className="space-y-8 text-sm text-muted-foreground leading-relaxed">
        <section className="space-y-3">
          <h2 className="text-lg font-bold text-foreground">1. Definitions</h2>
          <ul className="list-disc pl-5 space-y-2">
            <li><strong>Personal Data:</strong> Information that identifies, relates to, or could reasonably be linked with a person or household.</li>
            <li><strong>Usage Data:</strong> Information collected automatically when the Service is accessed, such as browser, device, request, diagnostic, and interaction data.</li>
            <li><strong>Cookies:</strong> Small files stored on your device (computer or mobile device).</li>
            <li><strong>Service Providers:</strong> Companies that process information for Aura so we can host, secure, analyze, support, and operate the Service.</li>
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-bold text-foreground">2. Information Collection and Use</h2>
          <p>We collect several different types of information for various purposes to provide and improve our Service to you.</p>
          
          <h3 className="text-sm font-semibold text-foreground mt-4">Types of Data Collected:</h3>
          <div className="space-y-3 pl-4 border-l-2 border-border">
            <p><strong>A. Personal Data</strong></p>
            <p>While using our Service, we may collect information you provide or generate through your use of Aura, including:</p>
            <ul className="list-disc pl-5 space-y-1">
              <li>Account information, such as name, email address, username, password hash, OAuth account identifiers, profile image, role, plan, and email verification status.</li>
              <li>Collection information, such as cards you save, quantities, condition, notes, folders, decks, watchlist entries, notifications, and portfolio snapshots.</li>
              <li>Scanner information, such as submitted card images or image data, OCR output, confidence scores, match results, scan feedback, capture-rejection reasons, timing data, and diagnostic telemetry.</li>
              <li>Support information, such as the name, email address, subject, and message you submit through our contact form.</li>
            </ul>

            <p className="mt-4"><strong>B. Usage Data</strong></p>
            <p>We may collect information about how the Service is accessed and used, including IP address, browser type, device information, pages visited, dates and times of requests, API response status, crash or error details, and other diagnostic data needed to operate and secure the Service.</p>
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-bold text-foreground">3. Image & Scanning Uploads</h2>
          <p>
            Our Service offers an AI-powered trading card scanner. When you upload or capture an image of a trading card:
          </p>
          <ul className="list-disc pl-5 space-y-2">
            <li>The image or image data is sent to our servers and AI recognition providers, including OpenAI, to read card details and compare possible matches.</li>
            <li>Aura may store scan-history and diagnostic records, including OCR text, match confidence, selected card identifiers, timing data, and error information so we can improve scanner reliability, enforce scan limits, and troubleshoot support requests.</li>
            <li>When a scan is accepted or you save a selected card, Aura stores the card record and provider-hosted card image URLs needed to show your collection. Aura does not intentionally make your private scan images public.</li>
            <li>You can delete your account from Settings or contact us to request deletion of personal data associated with your account, subject to limited records we may need to retain for security, abuse prevention, legal compliance, or dispute handling.</li>
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-bold text-foreground">4. Use of Data</h2>
          <p>Aura uses the collected data for various purposes:</p>
          <ul className="list-disc pl-5 space-y-2">
            <li>To provide and maintain our Service, including authentication, card scanning, collection tracking, watchlists, and notifications</li>
            <li>To notify you about changes to our Service</li>
            <li>To allow you to participate in interactive features of our Service when you choose to do so</li>
            <li>To provide customer support and gather analysis to improve the Service</li>
            <li>To monitor the usage of our Service and detect, prevent, investigate, and address fraud, abuse, security issues, and technical problems</li>
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-bold text-foreground">5. GDPR & CCPA Compliance (Data Protection Rights)</h2>
          <p>
            Depending on where you live, including if you are in the European Economic Area, United Kingdom, California, or another jurisdiction with privacy rights, you may have certain rights over your Personal Data. Aura aims to take reasonable steps to let you access, correct, export, delete, or limit the use of your Personal Data.
          </p>
          <p>Under certain circumstances, you have the following data protection rights:</p>
          <ul className="list-disc pl-5 space-y-2">
            <li><strong>The right to access:</strong> You can request copies of your personal data.</li>
            <li><strong>The right to rectification:</strong> You can request that we correct any information you believe is inaccurate.</li>
            <li><strong>The right to erasure (&quot;Right to be Forgotten&quot;):</strong> You can request that we erase your personal data under certain conditions.</li>
            <li><strong>The right to restrict processing:</strong> You can request that we restrict the processing of your personal data.</li>
            <li><strong>The right to data portability:</strong> You have the right to be provided with a copy of the information we have on you in a structured, machine-readable format.</li>
            <li><strong>The right to withdraw consent:</strong> You also have the right to withdraw your consent at any time where Aura relied on your consent to process your personal information.</li>
            <li><strong>The right to opt out of sale or sharing:</strong> Aura does not sell your personal information. If we ever use advertising or cross-context behavioral tracking that qualifies as sharing under applicable law, we will provide a clear opt-out mechanism.</li>
            <li><strong>The right to non-discrimination:</strong> We will not discriminate against you for exercising privacy rights.</li>
          </ul>
          <p>
            To exercise these rights, use the account deletion control in Settings or contact us through <a href="/contact" className="text-primary hover:underline">our contact page</a>. We may need to verify your identity before completing a request.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-bold text-foreground">6. Service Providers & Third-Party Sharing</h2>
          <p>
            We use third-party Service Providers to host, secure, operate, and improve Aura. These providers process information only as needed to perform services for us, subject to their own security and data-processing commitments.
          </p>
          <ul className="list-disc pl-5 space-y-2">
            <li><strong>Hosting and infrastructure:</strong> Vercel and any backend or database hosting providers configured for the Service, such as Supabase or Render.</li>
            <li><strong>Authentication:</strong> NextAuth/Auth.js and OAuth providers such as Google when you choose to sign in that way.</li>
            <li><strong>AI and card data:</strong> OpenAI for image understanding, plus card-data and pricing providers such as TCGPlayer, Scryfall, YGOPRODeck, Pokemon TCG APIs, and Cardmarket-derived metadata where available.</li>
            <li><strong>Email and support:</strong> Resend or other configured email providers used to deliver verification and support messages.</li>
            <li><strong>Error monitoring:</strong> Sentry, if enabled, for crash and error diagnostics. Aura redacts inline scan-image data from error events and does not enable session replay by default.</li>
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-bold text-foreground">7. Retention and Account Deletion</h2>
          <p>
            We keep account, collection, scan, watchlist, notification, and support records for as long as needed to provide the Service, improve scanner quality, protect the Service, comply with law, and resolve disputes. You may delete your account from Settings. Account deletion removes your account record and account-linked collection, scan history, watchlist, notification, folder, deck, portfolio, capture-rejection, and scan-feedback records from Aura&apos;s primary database, except where limited retention is required or permitted by law.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-bold text-foreground">8. Changes to This Privacy Policy</h2>
          <p>
            We may update our Privacy Policy from time to time. We will notify you of any changes by posting the new Privacy Policy on this page and updating the &quot;Last Updated&quot; date at the top of this Privacy Policy.
          </p>
        </section>
      </div>
    </div>
  );
}
