import Stripe from 'stripe';

const secretKey = process.env.STRIPE_SECRET_KEY;

if (!secretKey) {
  throw new Error('STRIPE_SECRET_KEY não foi configurada no .env');
}

const stripe = new Stripe(secretKey);

export default stripe;
