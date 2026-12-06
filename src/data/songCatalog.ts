export interface CatalogSong {
  id: string;
  title: string;
  composer: string;
  fileName: string;
  fileUrl: string;
  sourceUrl: string;
  sourceTitle: string;
}

export const SONG_CATALOG: CatalogSong[] = [
  {
    id: 'bach-polonaise-f-major',
    title: 'Polonaise in F major, BWV Anh. 117a',
    composer: 'Johann Sebastian Bach',
    fileName: 'bach-polonaise-f-major.mid',
    fileUrl: `${import.meta.env.BASE_URL}songs/bach-polonaise-f-major.mid`,
    sourceUrl: 'https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1013',
    sourceTitle: 'Mutopia Project · Public Domain',
  },
  {
    id: 'beethoven-sonata-op2-no1-movement1',
    title: 'Piano Sonata No. 1, Op. 2 No. 1 · I. Allegro',
    composer: 'Ludwig van Beethoven',
    fileName: 'beethoven-sonata-op2-no1-movement1.mid',
    fileUrl: `${import.meta.env.BASE_URL}songs/beethoven-sonata-op2-no1-movement1.mid`,
    sourceUrl: 'https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1211',
    sourceTitle: 'Mutopia Project · Public Domain',
  },
];
