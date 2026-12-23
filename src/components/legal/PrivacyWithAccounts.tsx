import { ACCOUNTS_POLICY_DATE } from "./dates";
import { Section } from "./Section";

// The privacy policy once accounts are on. Every sentence must be true of the code: the
// evidence for each claim is listed in
// .superpowers/sdd/2026-12-21-plan-6-privacy-deletion-launch/task-5-report.md. Change the
// code and this page together. "Who Runs This Site", "Anonymous Usage Statistics", "The
// Chat Assistant" and "Contact" are word for word the same as in PrivacyWithoutAccounts.
export function PrivacyWithAccounts() {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
      <div className="mb-10">
        <h1 className="text-5xl leading-none font-[family-name:var(--font-heading)]">
          Privacy Policy
        </h1>
        <p className="text-[15px] text-text-muted mt-2 max-w-lg">
          What this site collects, what it does not, and how to remove your
          data.
        </p>
        <p className="text-xs text-text-muted/70 mt-3">
          {`Last updated ${ACCOUNTS_POLICY_DATE}`}
        </p>
      </div>

      <div className="mb-10 max-w-3xl leading-relaxed">
        <span className="font-semibold">The short version.</span> You can use
        this site without an account, and then your plan stays in your browser.
        If you sign in, we store what you enter about your children: names,
        photos, courses and grades. Only your family can open it on the site.
        Nothing is sold, and there is no advertising. You can download your
        children&rsquo;s plans and grades, and delete everything yourself.
      </div>

      <Section id="who" title="Who Runs This Site">
        <div className="prose-card">
          <p>
            This site is built and operated by Thomas Suharto, a parent of a
            Montclair High School student, as a personal project. It is
            <strong> not affiliated with, endorsed by, or operated by</strong>{" "}
            Montclair High School or Montclair Public Schools.
          </p>
          <p>
            Questions about privacy can be sent to{" "}
            <a
              href="mailto:tomsuharto@gmail.com"
              className="text-mountie-blue underline"
            >
              tomsuharto@gmail.com
            </a>
            .
          </p>
        </div>
      </Section>

      <Section id="plan" title="Without An Account">
        <div className="prose-card">
          <p>
            When you build a four-year plan without signing in, it is saved in
            your browser&rsquo;s local storage on the device you are using. It is
            not sent to a server or kept in a database. Nobody else can see it,
            including the operator of this site.
          </p>
          <p>
            Because it lives in your browser, the plan disappears if you clear
            your browsing data, use private browsing, or switch to a different
            browser or device.
          </p>
          <p>
            If you tell the planner what grade you are in, your graduation year
            is saved in the same place. Clearing your browser&rsquo;s site data
            for this site removes it.
          </p>
          <p>
            If you choose a report card or schedule PDF, it is read on your
            device and never sent to us. We keep only the courses and grades you add.
          </p>
          <p>
            The share feature builds a link that contains your course selections
            encoded in the web address itself. Nothing is stored on a server when
            you share. Anyone you send that link to can see the plan it
            describes, so treat it the way you would treat any other link you
            send.
          </p>
        </div>
      </Section>

      <Section id="account-data" title="If You Sign In">
        <div className="prose-card">
          <p>Signing in is optional. If you do, the site stores:</p>
          <ul>
            <li>
              <strong>From Google:</strong> your name, email address, profile
              picture link and Google account ID. Never your password.
            </li>
            <li>
              <strong>What you enter:</strong> each child&rsquo;s name or
              nickname, graduating class and photo; their courses; their grades;
              and who last changed a course or grade.
            </li>
            <li>
              <strong>Family links:</strong> who is in your family, and the
              invites you create.
            </li>
            <li>
              <strong>Technical:</strong> when you signed in, the date you last
              used the site, and the IP address and browser of each active
              session.
            </li>
            <li>
              <strong>Your agreement:</strong> which version of the terms and
              this policy you agreed to, and when.
            </li>
          </ul>
        </div>
      </Section>

      <Section id="access" title="Who Can See It">
        <div className="prose-card">
          <p>
            Parents in a family see everything in it, including each
            other&rsquo;s names and email addresses. A linked student sees only
            their own profile.
          </p>
          <p>
            Someone opening an invite link sees the name of the person who sent
            it and, for a student invite, the child&rsquo;s name.
          </p>
          <p>
            The operator can technically access the database to run and repair
            the site, and does not look at family data otherwise. The school
            can&rsquo;t see it.
          </p>
        </div>
      </Section>

      <Section id="storage" title="Where It Is Kept">
        <div className="prose-card">
          <p>
            Account data is kept by Supabase, in the United States (Virginia).
            Vercel hosts the site. Google handles sign-in. Supabase and Vercel
            keep standard technical logs of requests, including sign-ins,
            sign-outs and session renewals. These logs include IP addresses.
          </p>
          <p>
            A backup is made every week. Each backup is encrypted and kept on the
            operator&rsquo;s own computer for up to 8 weeks.
          </p>
        </div>
      </Section>

      <Section id="cookies" title="Cookies">
        <div className="prose-card">
          <p>
            Signing in sets cookies that keep you signed in. The site sets no
            other cookies.
          </p>
          <p>
            Your browser also remembers which child you last opened, and a few
            small things that help the site work, such as an invite you are in
            the middle of accepting.
          </p>
        </div>
      </Section>

      <Section id="analytics" title="Anonymous Usage Statistics">
        <div className="prose-card">
          <p>
            This site uses Vercel Web Analytics to count visits. It is
            cookie-free and does not follow you to other websites. It records
            aggregate information only:
          </p>
          <ul>
            <li>Which pages were viewed, and how many times</li>
            <li>The site or search engine you arrived from</li>
            <li>Approximate country</li>
            <li>Device type, browser, and operating system</li>
          </ul>
          <p>
            There is no way to identify an individual person from this data, and
            it is not combined with anything else. There are no advertising
            networks, tracking pixels, or third-party marketing tools on this
            site.
          </p>
        </div>
      </Section>

      <Section id="chat" title="The Chat Assistant">
        <div className="prose-card">
          <p>
            The chat assistant answers questions about the course catalog. When
            you send it a message, that message is transmitted to Anthropic,
            which runs the AI model that generates the reply. Anthropic processes
            it under its own terms and privacy policy.
          </p>
          <p>
            <strong>
              Please do not type personal information into the chat.
            </strong>{" "}
            It does not need your name, your student ID, your grades, or your
            contact details to answer a question about courses, and there is no
            reason to send those to a third party.
          </p>
          <p>
            Conversations are not stored by this site and are not linked to you.
          </p>
        </div>
      </Section>

      <Section id="students" title="Students And Children">
        <div className="prose-card">
          <p>
            You must be 13 or older to sign in. A parent may add a profile for a
            younger child.
          </p>
          <p>
            Parents can remove a student&rsquo;s access or delete a child&rsquo;s
            profile at any time.
          </p>
          <p>
            If a child under 13 has signed in, write to{" "}
            <a
              href="mailto:tomsuharto@gmail.com"
              className="text-mountie-blue underline"
            >
              tomsuharto@gmail.com
            </a>{" "}
            and we&rsquo;ll delete the account.
          </p>
        </div>
      </Section>

      <Section id="delete" title="Downloading And Deleting">
        <div className="prose-card">
          <p>
            <strong>Download my data</strong> and{" "}
            <strong>Delete my account</strong> are on the Your family page (Your
            profile, for students).
          </p>
          <p>
            If you&rsquo;re the only parent, deleting your account removes the
            whole family&rsquo;s data. That includes the profile, plan and grades
            of a student linked to your family. The student&rsquo;s login stays,
            with nothing in it.
          </p>
          <p>
            If another parent remains, the children&rsquo;s data stays with
            them. Only your login and your place in the family go.
          </p>
          <p>
            A student who deletes their account removes only their login. Their
            profile stays with the family.
          </p>
          <p>
            When your family&rsquo;s data is deleted, its photos are removed
            right away, or within about a week if that fails. Because each weekly
            backup is kept for up to 8 weeks, anything you delete can stay in the
            backups for up to 8 weeks after it is removed.
          </p>
          <p>
            Without an account, use the <strong>Clear all</strong> button in the
            planner, or clear your browser&rsquo;s site data for this site.
          </p>
        </div>
      </Section>

      <Section id="inactive" title="Inactive Accounts">
        <div className="prose-card">
          <p>
            Accounts not used for four years are deleted automatically. We
            don&rsquo;t send a warning. The only parent in a family is kept while
            a student linked to that family is still using the site. When an
            inactive family&rsquo;s data is deleted, its photos are removed
            within about a week.
          </p>
        </div>
      </Section>

      <Section id="not-collected" title="What This Site Does Not Do">
        <div className="prose-card">
          <ul>
            <li>No advertising, and no data sold or shared with advertisers</li>
            <li>No cross-site tracking</li>
            <li>No newsletters or marketing email</li>
            <li>No connection to Genesis, your transcript, or school records</li>
          </ul>
        </div>
      </Section>

      <Section id="changes" title="Changes To This Policy">
        <div className="prose-card">
          <p>
            If what this site collects changes, this page and the date at the top
            will change first.
          </p>
        </div>
      </Section>

      <Section id="contact" title="Contact">
        <div className="prose-card">
          <p>
            Thomas Suharto
            <br />
            <a
              href="mailto:tomsuharto@gmail.com"
              className="text-mountie-blue underline"
            >
              tomsuharto@gmail.com
            </a>
          </p>
        </div>
      </Section>
    </div>
  );
}
