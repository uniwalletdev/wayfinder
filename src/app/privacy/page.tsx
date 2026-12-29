import type { Metadata } from "next"
import Link from "next/link"
import InfoPage from "@/components/InfoPage"
import DataControls from "@/components/DataControls"

export const metadata: Metadata = {
  title: "Privacy",
  description: "What Findway keeps on your device, what it sends to the server, and what it never collects.",
  alternates: { canonical: "/privacy" },
}

// A technical summary of what the app does with data, written from the code
// it describes (see docs/location-data-and-gdpr.md for the fuller analysis).
// It is not a legal notice: the organisation deploying Findway is the data
// controller and publishes its own.
export default function PrivacyPage() {
  return (
    <InfoPage
      eyebrow="Privacy"
      title="What Findway does with your data"
      lead="A plain description of what stays on your phone, what leaves it and why."
      updated="December 2026"
    >
      <h2>Who we are</h2>
      <p>
        Findway is run by Universal Wallet Ltd, a company registered in England and Wales (company number{" "}
        <a href="https://find-and-update.company-information.service.gov.uk/company/16695347">16695347</a>), registered office 128 City Road, London
        EC1V 2NX. We are responsible for the data described here (the controller, in data protection terms). To ask about it, use the form on
        the <Link href="/support#contact">Support</Link> page.
      </p>

      <h2>No account needed</h2>
      <p>
        You never have to sign in to find a ward. Signing in is optional and only exists to carry saved places and the venues you have mapped
        between your devices. Without it, nothing about you is stored on a server.
      </p>

      <h2>Kept on your device</h2>
      <ul>
        <li>The place you last had open, your map style and view, and whether you prefer step-free routes and spoken directions.</li>
        <li>Any places, floor plans and corridors you have mapped yourself, unless you chose to publish them.</li>
        <li>Places someone else published that you chose to hide from your list.</li>
        <li>
          The hospitals and places you opened recently, and the ones you saved, so the map can offer them again. Remove one with the cross beside
          it, or clear your browser&apos;s data.
        </li>
        <li>
          A place you picked while away from the hospital, for 12 hours, so Findway can offer &ldquo;Continue to&rdquo; it when you arrive. The
          cross on that card forgets it.
        </li>
        <li>
          A random identifier for this browser, used so that several people walking the same corridor can be counted as several people, and
          so that someone who publishes abusive places can be stopped from publishing more.
        </li>
        <li>
          In the iPhone and Android apps only: the day you first opened Findway and the day you last opened it, so the app can tell the server
          &ldquo;first open today&rdquo; without saying who you are (see &ldquo;Counting how Findway is used&rdquo; below).
        </li>
        <li>Which message from Findway you have already seen, so a banner does not come back.</li>
        <li>In the apps, if you turned notifications on: which kinds you chose, and the address described below.</li>
      </ul>
      <p>All of this is in your browser’s storage and goes when you clear it.</p>
      <p>
        The iPhone and Android apps keep their screens up to date on their own: when they open, they ask findway.ai whether newer
        screens are published and download them from GitHub, where Findway publishes them. They send only which app version and
        screens they have, nothing about you.
      </p>

      <h2>Your location</h2>
      <p>
        Your position is worked out on the phone, from GPS outside and from your steps and compass inside. It is used to draw the blue dot,
        to build routes and to advance directions as you walk. It is not sent anywhere while you browse the map.
      </p>
      <p>
        <strong>While you are being guided</strong>, the path you walk is sent to the server as an anonymous corridor trace, tagged with the
        browser identifier above, so the map of that hospital can improve. On a deployment with no database it is discarded. This is the one
        place location leaves the device, and it starts when you press Start and stops when you stop navigating or arrive.
      </p>
      <p>
        What is stored is the corridor, not the visit: the last 25 metres of every walk are cut off before it is saved, so the door you
        arrived at is not recorded; positions are rounded to about a metre; and every trace is deleted after 30 days. Searches that found
        nothing are deleted after 90 days.
      </p>
      <p>
        Two more things are sent while you are being guided, under the same rules. If you leave the route, the app sends where you left it
        and which way it was going, so a corridor people keep turning away from can be found. If you tap <strong>Can’t go this way</strong>,
        it sends the same with the reason you chose. If you arrive at a public place (an entrance, a reception, a toilet, a café, a lift or
        stairs), it sends where you stopped next to that place’s pin, so a pin in the wrong spot can be moved. It never sends an arrival at a
        ward, clinic or department, and never anything within 25 metres of where you are going. Each of these says whether you chose{" "}
        <strong>Visiting</strong> or <strong>Working here</strong>, so the map learns what works for visitors apart from what works for
        staff. Nothing about you changes the map on its own: a change needs several different phones to agree, and a person to confirm
        anything more than a preference.
      </p>
      <p>
        When you start a route at a hospital, one is added to a count for that place, for visitors or for people working there, on that
        day. Nothing else is sent with it: no identifier, no position and no time of day, so the count cannot be linked to you or to your
        other journeys. Your phone counts a place once a day. The counts put the places people go to most at the front of the hospital&apos;s
        buttons, and can suggest to Findway&apos;s staff that a place is for staff only, or that visitors are looking for one hidden from
        them. They are kept for 120 days.
      </p>

      <h2 id="your-data">Your data on this device</h2>
      <DataControls />

      <h2>Sent to the server when you use a feature</h2>
      <ul>
        <li>
          <strong>Address search.</strong> Typing something that is not a mapped place sends the text and your approximate position to the
          server, which asks a map provider for matching addresses.
        </li>
        <li>
          <strong>Searches that found nothing</strong> are recorded against the hospital, so the people who map it can see what visitors expected
          to find. Only the words typed are kept.
        </li>
        <li>
          <strong>Survey Mode</strong> and <strong>Upload plan</strong> send the camera frames or the plan image to the server, which passes them
          to an AI model to read signs and room labels. Both are things you start deliberately; frames are not kept after they are read.
        </li>
        <li>
          <strong>Snap the hospital map.</strong> If you photograph a hospital&apos;s wall map, the photo is sent to the server and read by an AI
          model, and the map made from it works on your phone straight away. The photo, the places read from it and where you placed it are also
          kept so Findway&apos;s staff can check them and, if approved, add them to that hospital&apos;s map for everyone. So staff can put it in
          the right place, where the photo was taken is sent with it: the location saved in the photo, if your phone saved one, or else where
          your phone was when you sent it, only if you have already let Findway use your location (it never asks for it to send a photo), and
          not kept if you sent it from away from the hospital. Nothing that identifies you is sent with it. Please photograph the map, not
          people. A photo map is deleted 30 days after it is rejected, 90 days after it is
          approved (the map made from it stays), and after 180 days if nobody has decided.
        </li>
        <li>
          <strong>Snap a sign.</strong> If you photograph the sign nearest to you to tell Findway where you are, the photo is sent to the server
          and read by an AI model, which returns the place names on it. The photo is not kept, and nothing that identifies you is sent with it.
        </li>
        <li>
          <strong>Voice search.</strong> Where your browser offers it, the microphone in the search box uses your browser&apos;s own speech
          recognition. Chrome sends what you say to Google, and Safari may send it to Apple, to turn it into text; Findway only receives the text.
          The apps don&apos;t offer it.
        </li>
        <li>
          <strong>Feedback.</strong> If you tap a face, which one, and the hospital you were in; it is counted, not linked to you. If you
          also write a note, the note, the hospital and its floor, and your email if you give one, so the team can reply. Both are kept like
          support messages (below). A note saying a route or the map was wrong may also be read by Anthropic’s Claude, an AI service, to
          suggest a fix to the map. Your email is never sent, and emails, phone numbers and long numbers in the note are removed first. What
          it suggests goes to a person to check; it never changes the map by itself.
        </li>
        <li>
          <strong>Map tiles</strong> for the street map are fetched from a map tile provider, which sees the request like any web server does.
        </li>
        <li>
          <strong>Places you publish.</strong> A public or unlisted place, and the points you add to it, are stored on the server so other
          people can open them, together with a one-way scramble of the browser identifier above, so that staff can stop someone who publishes
          abusive places. Delete a place you published from the places list and it is removed from the server.
        </li>
        <li>
          <strong>Reports and support messages.</strong> What you write, the place a report is about, and your email address if you give one,
          so the team can reply. Kept while the team deals with it and for 180 days after, and never more than a year.
        </li>
        <li>
          <strong>Visits from Findway&apos;s social posts.</strong> A link in one of Findway&apos;s own posts names the platform and the post
          (the <code>utm_</code> part of the address). When you open such a link, the server adds one to that post&apos;s count for the day, for
          the page you opened. Nothing else is kept: not your address, your device or anything that could tell one visitor from another, and no
          cookie is set. The counts are deleted after 400 days. If you go on to the App Store or Google Play from that page, the store is told
          which post you came from and reports installs per post to Findway, without saying who installed.
        </li>
        <li>
          <strong>Counting how Findway is used.</strong> So that we can see whether Findway is growing and helping people, the server counts,
          per day: page views and app opens; whether an open is a phone&apos;s first that day, week or month, and the week it first opened
          Findway; and how many hospitals were opened, routes planned, started and finished, QR codes scanned and routes shared. The app
          works these answers out itself and sends only yes or no, so nothing identifies you or your phone. Each count carries the country
          the request came from, not the address. On the website nothing is stored on your device for this: to count visitors, the address
          and browser are turned into a code that lasts one day and is then deleted with that day&apos;s salt, and the address itself is not
          kept. The counts are deleted after 400 days.
        </li>
        <li>
          <strong>Findway in ChatGPT, Claude and other AI assistants.</strong> When you ask an assistant to use Findway, it sends Findway the hospital and
          the place you asked about, and Findway answers with where it is and a link to directions. Findway does not receive your conversation,
          your name or your account, does not use anything else the assistant sends with the question, and does not keep the question once it
          has answered. It counts, per day, how many questions it answered for each assistant (ChatGPT, Claude and so on) and how many visits
          came from one, on the website or in the app: only the assistant&apos;s name, the kind of question and the day, never the question or
          anything about you. For that, the links in its answers name the assistant (<code>via=</code>), which is taken out of the address once
          counted. The counts are deleted after 400 days. The assistant&apos;s own privacy policy covers what it does with your conversation.
        </li>
      </ul>

      <h2 id="messages">Messages from Findway</h2>
      <ul>
        <li>
          <strong>Banners.</strong> Now and then Findway shows everyone a short message in the app or on the website, such as a greeting. It is the
          same for everybody, and we do not record who saw it.
        </li>
        <li>
          <strong>Notifications, in the apps.</strong> Off unless you turn them on under Help, then Notifications. If you do, the server keeps the
          address Apple or Google gives your phone for notifications, whether it is an iPhone or an Android phone, and which kinds you chose:
          not who you are, which hospitals you look at or where you are. Apple or Google delivers them. Turn them off in the same place and it
          is deleted at once; it is also deleted if the app is not opened for 400 days.
        </li>
        <li>
          <strong>Email to hospitals.</strong> People who manage a hospital&apos;s account may get occasional news and greetings at their work email
          address, because their organisation is a customer (our legitimate interest in keeping in touch with customers). Every one has an
          Unsubscribe link that takes effect at once. We use Resend, an email service, to send them. We keep who each was sent to and whether it
          arrived for 400 days, and keep an address that unsubscribed so that we do not write to it again. An address given with a report or
          support message is never used for this.
        </li>
      </ul>

      <h2 id="youtube">YouTube</h2>
      <p>
        Findway uses YouTube API Services for one thing: to upload Findway&apos;s own videos to Findway&apos;s own YouTube channel. Only Findway&apos;s staff
        can connect a YouTube channel, in the staff back office. Nobody using Findway to find their way is asked to sign in to Google or YouTube for
        this, and nothing about them is sent to YouTube by it.
      </p>
      <p>When a member of staff connects the channel, Findway:</p>
      <ul>
        <li>asks Google for permission to upload videos to the channel and to see which channel it is;</li>
        <li>
          keeps the channel&apos;s name and ID, and the access keys Google issues, which are stored encrypted. For each video it uploads, it also
          keeps the video&apos;s ID, its link and when it was posted;
        </li>
        <li>uses these only to upload the videos and to show staff what was posted. It does not sell them or share them with anyone else;</li>
        <li>sets one cookie in that member of staff&apos;s browser, for up to 10 minutes, to check that the sign-in is the one they started.</li>
      </ul>
      <p>
        Pressing Disconnect in the back office deletes the channel&apos;s details and access keys from Findway at once. Access can also be withdrawn at
        any time on{" "}
        <a href="https://security.google.com/settings/security/permissions" target="_blank" rel="noopener">
          Google&apos;s security settings page
        </a>
        . To have anything else Findway holds from YouTube deleted, ask through the <Link href="/support#contact">Support</Link> page and we will
        delete it within 7 days.
      </p>
      <p>
        Google handles data under the{" "}
        <a href="https://policies.google.com/privacy" target="_blank" rel="noopener">
          Google Privacy Policy
        </a>
        , and use of YouTube is covered by the{" "}
        <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener">
          YouTube Terms of Service
        </a>
        .
      </p>

      <h2>Not collected</h2>
      <ul>
        <li>No advertising or analytics trackers.</li>
        <li>No health information: the app knows the name of a ward, not why you are going there.</li>
        <li>
          No camera footage is stored on the server, and the camera is only used while a camera feature is open. The one photo kept is a hospital
          map you choose to send with Snap the hospital map, as described above; a sign you photograph is read and not kept.
        </li>
      </ul>

      <h2 id="delete-your-data">Deleting your data</h2>
      <p>
        You don&apos;t need an account to use the Findway map, and what the map sends does not carry your name. To delete what the server holds
        from your phone:
      </p>
      <ol>
        <li>
          <strong>Your walks.</strong> Open <Link href="#your-data">Your data on this device</Link> above (in the app: the ? button, then
          Privacy) and press <strong>Delete my walks from the server</strong>. Every corridor trace filed under this phone&apos;s identifier
          is deleted at once, and the identifier is forgotten.
        </li>
        <li>
          <strong>Places you published.</strong> Open the places list and tap the bin beside the place. It is removed from the server with the
          points in it.
        </li>
        <li>
          <strong>Notifications.</strong> In the app, open Help (the ? button) and turn both kinds off.
        </li>
        <li>
          <strong>Anything else</strong>, such as a report or support message you sent, or a place you published from a phone you no longer
          have, or an optional account you signed in with: use the form on the <Link href="/support#contact">Support</Link>
          {" page, choose \u201cPrivacy or my data\u201d, and say what to delete."} We delete it within 30 days, and reply if you leave an email address.
        </li>
      </ol>
      <p>If you ask for nothing, data is kept for these periods and then deleted:</p>
      <ul>
        <li>Corridor traces: 30 days.</li>
        <li>Searches that found nothing: 90 days. They carry no identifier, so they cannot be picked out for one person.</li>
        <li>Reports and support messages: 180 days after they are dealt with, never more than a year.</li>
        <li>Places you published: until you or the Findway team delete them.</li>
        <li>
          A publisher blocked for breaking the rules: the block is kept so that it holds, as a one-way scramble of the phone&apos;s identifier,
          not the identifier itself.
        </li>
      </ul>

      <h2>Where to ask</h2>
      <p>
        Questions about this summary, or requests about your data, go to the Findway team through the form on the{" "}
        <Link href="/support#contact">Support</Link> page. Questions about how a particular hospital or organisation uses Findway go to that
        organisation.
      </p>
    </InfoPage>
  )
}
