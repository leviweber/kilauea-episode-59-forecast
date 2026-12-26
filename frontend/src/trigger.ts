// Retool returns a handle. Some runtimes return the operation promise directly.
export async function resolveTrigger<T>(operation:{result:Promise<T>}|Promise<T>){
 return 'result' in operation ? operation.result : operation
}
