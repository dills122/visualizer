import { describe, expect, test } from 'vitest';
import { fromName } from '../src/own/name';

describe('a song without tags is named after its file', () => {
  test.each([
    ['03 - Artist - Title.mp3', 'Title', 'Artist'],
    ['Artist - Title.flac', 'Title', 'Artist'],
    ['Artist – Title.flac', 'Title', 'Artist'],
    ['Artist - Album - 03 - Title.mp3', 'Title', 'Artist'],
    ['Artist - Album - 03 Title.mp3', 'Title', 'Artist'],
    ['Artist - Title - Live.mp3', 'Title - Live', 'Artist'],
    ['Artist - 01 Title.mp3', 'Title', 'Artist'],
    ['artist_name_-_some_title.ogg', 'some title', 'artist name'],
    ['Title.mp3', 'Title', undefined],
    ['Song.One.wav', 'Song.One', undefined],
  ])('%s', (file, title, artist) => {
    expect(fromName(file)).toEqual({ title, artist });
  });

  test.each([
    '03 Title.mp3', '03. Title.mp3', '3. Title.mp3', '03 - Title.mp3', '03_Title.mp3', '03-Title.mp3', '12) Title.mp3', '1-03 Title.m4a',
  ])('the track number goes: %s', (file) => {
    expect(fromName(file)).toEqual({ title: 'Title' });
  });

  test.each(['99 Problems', '7 rings', '1979', '03', '24-7', '3.14', 'Mr. Blue Sky', '1-800'])('but a number in the title stays: %s', (title) => {
    expect(fromName(`${title}.mp3`)).toEqual({ title });
  });

  test('or in the name of the artist', () => {
    expect(fromName('50 Cent - 21 Questions.mp3')).toEqual({ title: '21 Questions', artist: '50 Cent' });
  });

  test('accents stored in two pieces, as Macs do, are put together', () => {
    expect(fromName('Beyonce\u0301 - De\u0301ja\u0300 Vu.mp3')).toEqual({ title: 'D\u00e9j\u00e0 Vu', artist: 'Beyonc\u00e9' });
  });

  test('there is always something to show', () => {
    for (const odd of ['', '.mp3', ' .mp3', ' - .mp3', '03 - .mp3', '-', '\0\n.mp3']) {
      expect(fromName(odd).title, JSON.stringify(odd)).not.toBe('');
    }
    expect(fromName(`${'x'.repeat(5000)}.mp3`).title.length).toBeLessThanOrEqual(200);
  });
});
