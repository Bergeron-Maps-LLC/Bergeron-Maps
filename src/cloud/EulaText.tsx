import { EULA_TEXT } from '../legal/eulaText';

/** The End User License Agreement's text, in English as the attorney wrote it: on its page (#/eula) and the I agree screen. */
export function EulaText() {
  return (
    <>
      {EULA_TEXT.intro.map((p) => (
        <p key={p}>{p}</p>
      ))}
      {EULA_TEXT.sections.map((s) => (
        <section key={s.heading}>
          <h3>{s.heading}</h3>
          {s.paragraphs.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </section>
      ))}
    </>
  );
}
