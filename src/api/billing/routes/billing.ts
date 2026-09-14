export default {
  routes: [
    {
      method: 'POST',

      path: '/billing/checkout',

      handler: 'billing.createCheckout',

      config: {
        policies: [],
        middlewares: [],
      },
    },

    {
      method: 'GET',

      path: '/billing/order/:orderId',

      handler: 'billing.getOrderResult',

      config: {
        policies: [],
        middlewares: [],
      },
    },

    {
      method: 'POST',

      path: '/billing/webhook',

      handler: 'billing.webhook',

      config: {
        auth: false,

        policies: [],
        middlewares: [],
      },
    },
  ],
};
