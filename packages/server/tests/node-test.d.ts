/* 服务端固定使用 @types/node 17，尚未内置 node:test 类型声明；
   测试脚本只通过 ts-node 转译运行，这里补一个最小声明让 tsc 通过。 */
declare module "node:test" {
    const test: any;
    export default test;
}
