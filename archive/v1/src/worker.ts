// Workers Static Assets 模式：静态文件由平台直接托管，此文件仅作入口
export default {
  async fetch() {
    return new Response('star-battleship', { status: 200 });
  }
};
