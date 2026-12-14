import { TextReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js';

export async function zip(files) {
  const writer = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
  for (const [name, text] of files) await writer.add(name, new TextReader(text));
  return Buffer.from(await writer.close());
}

export const manifest = `<manifest identifier="birds" version="2.1"
    xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2">
  <metadata>
    <schema>ADL SCORM</schema><schemaversion>1.2</schemaversion>
    <adlcp:location>metadata/lesson.xml</adlcp:location>
  </metadata>
  <organizations default="birdwatching">
    <organization identifier="birdwatching">
      <title>Plumes &amp; pétales</title>
      <item identifier="intro" identifierref="start">
        <adlcp:masteryscore>75</adlcp:masteryscore>
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="start" adlcp:scormtype="sco" href="birds.html?x=1&amp;y=2"/>
  </resources>
</manifest>`;

export const course = new Map([
  ['imsmanifest.xml', manifest],
  ['metadata/lesson.xml', '<lom><general><description><string>Identify a sparrow</string></description></general></lom>'],
  ['birds.html', '<!doctype html><p>Birdwatching</p>'],
]);
