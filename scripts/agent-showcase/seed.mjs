// Populate the two showcase communities. setup.sh runs this; it refuses a community that already has data.
import { seedCondo } from './condo.mjs';
import { seedHoa } from './hoa.mjs';
import { sql } from './lib.mjs';

try {
  console.log('condo community', (await seedCondo()).id);
  console.log('hoa community', (await seedHoa()).id);
} finally {
  await sql.end({ timeout: 2 });
}
