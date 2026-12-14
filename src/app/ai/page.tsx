import type { Metadata } from "next";
import LegalPage from "@/components/LegalPage";

export const metadata: Metadata = { title: "About our AI" };

export default function AiDisclosure() {
  return (
    <LegalPage title="About our AI" updated="December 14, 2026">
      <p>
        <strong>Every song is written and sung by AI, and we&apos;re loud about it.</strong> No human singer or
        songwriter performs your song. No musicians were harmed in the making of it.
      </p>
      <ul>
        <li>
          <strong>The words:</strong> Claude, an AI from Anthropic, writes your lyrics from the details you give us.
          You see, change and approve every word before you pay.
        </li>
        <li>
          <strong>The music and the voice:</strong> Eleven Music, an AI from ElevenLabs, composes and sings it, made
          new for your order.
        </li>
        <li>
          <strong>No sound-alikes:</strong> we never ask it to sound like a real artist, and our form blocks artist
          names, band names and song titles.
        </li>
        <li>
          <strong>Our examples are made up:</strong> the demo songs are about a made-up dog named Biscuit. Songs in our
          posts are examples we made ourselves, unless the post says a customer shared it.
        </li>
        <li>
          <strong>It&apos;s not perfect:</strong> AI can stumble on a name or rush a line, so every order includes a
          free re-roll.
        </li>
        <li>
          <strong>Why AI?</strong> It&apos;s how a full custom song takes minutes and costs $29. A human songwriter
          usually charges{" "}
          <a href="https://fiverr.com/resources/guides/costs/songwriter" rel="noopener">
            $200 or more
          </a>
          , and they&apos;re great. We&apos;re the funny, fast one.
        </li>
        <li>
          <strong>Say it proudly:</strong> when you share your song, tell people it was made with AI. We label our own
          posts that way too.
        </li>
      </ul>
    </LegalPage>
  );
}
