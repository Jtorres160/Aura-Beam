import { Calendar } from "lucide-react";

export const metadata = {
  title: "Cookie Policy | Aura",
  description: "Read the Aura Cookie Policy. Understand how we use cookies, NextAuth tokens, and local storage to enhance your browsing experience.",
};

export default function CookiesPage() {
  return (
    <div className="space-y-8 max-w-3xl mx-auto">
      {/* Page Title */}
      <div className="space-y-3 border-b border-border pb-6">
        <h1 className="text-3xl font-extrabold tracking-tight">Cookie Policy</h1>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Calendar className="h-3.5 w-3.5" />
          <span>Last Updated: June 3, 2026</span>
        </div>
      </div>

      <p className="text-sm text-muted-foreground leading-relaxed">
        This Cookie Policy explains how Aura (&quot;we&quot;, &quot;us&quot;, or &quot;our&quot;) uses cookies and similar tracking technologies when you use our website at <a href="https://aura-beam.vercel.app" className="text-primary hover:underline">https://aura-beam.vercel.app</a> (the &quot;Service&quot;).
      </p>

      {/* Policy Content */}
      <div className="space-y-8 text-sm text-muted-foreground leading-relaxed">
        <section className="space-y-3">
          <h2 className="text-lg font-bold text-foreground">1. What are Cookies and Tracking Technologies?</h2>
          <p>
            Cookies are small data files stored on your computer or mobile device when you visit a website. They are widely used by website owners to make their websites work, or to work more efficiently, as well as to provide reporting information.
          </p>
          <p>
            In addition to cookies, we may use other local storage technologies, such as browser LocalStorage, to cache image previews, save camera choices, and store dark mode configurations.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-bold text-foreground">2. Why Do We Use Cookies?</h2>
          <p>
            We use first-party cookies and similar local storage for several reasons. Some storage is required for the Service to operate, and we refer to this as &quot;essential&quot; or &quot;strictly necessary.&quot; We do not currently use advertising cookies or cross-site behavioral advertising cookies.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-bold text-foreground">3. Types of Cookies and Caching We Use</h2>
          <div className="space-y-6">
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-foreground">A. Strictly Necessary (Essential) Cookies</h3>
              <p>These cookies are critical to authenticate users and prevent fraudulent use of user accounts. For example, our NextAuth framework utilizes secure cookies to hold your encrypted session key once you sign in:</p>
              <ul className="list-disc pl-5 space-y-1 text-xs">
                <li><code>next-auth.session-token</code> (stores active session data for logins)</li>
                <li><code>next-auth.csrf-token</code> (protects your account from Cross-Site Request Forgery attacks)</li>
                <li><code>next-auth.callback-url</code> (remembers where to redirect you after a successful OAuth login)</li>
              </ul>
            </div>

            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-foreground">B. Functionality and Preference Settings</h3>
              <p>We use browser local storage, which is similar to cookies, to retain your interface preferences between sessions. This includes:</p>
              <ul className="list-disc pl-5 space-y-1 text-xs">
                <li>Theme preferences (saving your dark theme preference so the screen does not flicker light mode when loading)</li>
                <li>Camera device ID configuration (saving which phone/webcam camera you selected for card scanning)</li>
                <li>Card-view and scan-sound preferences</li>
                <li>Your cookie-consent banner choice</li>
              </ul>
            </div>

            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-foreground">C. Error Monitoring and Diagnostics</h3>
              <p>We may use error monitoring, such as Sentry, to understand crashes and server errors. Aura configures this for errors only, disables session replay by default, and redacts inline scan-image data from error events. If we add analytics, advertising cookies, or tracking later, we will update this policy and provide any consent or opt-out controls required by law.</p>
            </div>
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-bold text-foreground">4. How Can I Control Cookies?</h2>
          <p>
            You can set or amend your web browser controls to accept or refuse cookies. Essential authentication cookies are required for secure account features such as dashboard binders, collections, and account profiles. If optional analytics or advertising storage is introduced later, Aura will provide the required controls before using it.
          </p>
          <p>
            To manage your cookies, check your browser&apos;s help menu (typically under &quot;Privacy &amp; Security&quot; or &quot;Clear Browsing Data&quot;).
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-bold text-foreground">5. Updates to This Cookie Policy</h2>
          <p>
            We may update this Cookie Policy from time to time in order to reflect, for example, changes to the cookies we use or for other operational, legal, or regulatory reasons. Please re-visit this Cookie Policy regularly to stay informed about our use of cookies and related technologies.
          </p>
        </section>
      </div>
    </div>
  );
}
