// Extra photos for the sample listings (free images from Unsplash; sources in the README).
// `npm run photos` downloads them to public/images/exemplos. Without the files, each sample keeps its cover photo.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Sample listing -> [room, image, photo page id on Unsplash].
export const samplePhotos = {
  1: [
    ['jantar', '1761658644899-d1754c05c4d5', '98h8i2twi2U'],
    ['cozinha', '1781249144275-c04daed37031', 'xLEQEF3cC1s'],
    ['quarto', '1776348065117-02285a905b0b', 'f_mWO1Spf4w'],
    ['banheiro', '1595514534892-a1ce92ee8677', 'x6JROi1m_a0'],
  ],
  2: [
    ['jantar', '1788823474300-8f0b401476f8', '3VcUCMoIO7k'],
    ['cozinha', '1630699294544-d3fb634e2de4', 'LbVRBeF8aRU'],
    ['quarto', '1630699375019-c334927264df', '0jmXOqUhpTQ'],
    ['banheiro', '1638799869566-b17fa794c4de', 'Dk_o7KQyGkI'],
  ],
  3: [
    ['sala', '1686056040370-b5e5c06c4273', '4LngtXlsjJs'],
    ['cozinha', '1759691554646-8155da2172ee', 'Q4sZJNMKDuw'],
    ['quarto', '1612320583049-eabe3c21bd94', 'i9Lp1hd5M-c'],
    ['banheiro', '1776525433347-13ffc965601a', 'q-LqibnwN8Y'],
  ],
  4: [
    ['jantar', '1612320648993-61c1cd604b71', '9vvp_nuVaJk'],
    ['cozinha', '1759691337957-ebc9ed54dc44', 'ImHGMkJ_Mvg'],
    ['quarto', '1612320743558-020669ff20e8', 'mVLMZiILyxM'],
    ['banheiro', '1742134131017-44d377a611b1', 'lXHnEe5AGVo'],
  ],
  5: [
    ['quarto', '1774578342100-f779e988c83d', 'kUd6KkVfbCY'],
    ['cozinha', '1610527003928-47afd5f470c6', 'Wj6oZNCAzs4'],
    ['banheiro', '1595514535711-c31bb982d8b3', 'IPyaYDuC39g'],
  ],
  6: [
    ['quarto', '1560448075-57d0285fc59b', 'Sh22mtTd2GA'],
    ['cozinha', '1560448075-cbc16bb4af8e', '21xbUDIN8ao'],
    ['banheiro', '1667550177753-52b318cd4d40', 'SWSY0NEicIs'],
  ],
  7: [
    ['jantar', '1797679767428-2ba0235dbb8e', 'eydz_xlc8VY'],
    ['cozinha', '1484154218962-a197022b5858', 'MP0bgaS_d1c'],
    ['quarto', '1649068559107-e5d936141e44', '7wEy-0AHgeQ'],
    ['banheiro', '1646974400439-8472d58bb19e', 'hYexJa2IrVo'],
  ],
  8: [
    ['quarto', '1702014861736-d62834317c5e', 'qbhF5gOzhVU'],
    ['cozinha', '1702014857653-dcea938d51f0', 'dEuvqNbwRuw'],
    ['banheiro', '1667550109459-7251955bced4', '9nOCQu7CqLk'],
  ],
};

export const samplePath = (id, room) => `/images/exemplos/${id}-${room}.jpg`;
const ready = {};
for (const [id, photos] of Object.entries(samplePhotos))
  ready[id] = photos
    .map(([room]) => samplePath(id, room))
    .filter((path) => existsSync(fileURLToPath(new URL('./public' + path, import.meta.url))));

// Only untouched samples get the extra photos; anything edited keeps its own.
export const withSamplePhotos = (stay) =>
  stay.demo && stay.photos.length === 1 && stay.photos[0] === `/images/stay-${stay.id}.jpg` && ready[stay.id]?.length
    ? { ...stay, photos: [...stay.photos, ...ready[stay.id]] }
    : stay;
