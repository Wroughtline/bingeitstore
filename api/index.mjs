import { createStoreHandler } from '../server/api.mjs';

export const config = {
  maxDuration: 60,
  api: {
    bodyParser: false,
  },
};

const storeHandler = createStoreHandler();

export default async function handler(req, res) {
  return storeHandler(req, res);
}
