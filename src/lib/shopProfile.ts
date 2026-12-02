import type {Shop,User,Subscription} from '@/types';
export function normalizeProfile({shop,role,user,subscription}:{shop:Shop;role?:string;user?:User;subscription?:Subscription|null}){
 if(!shop?.id||!user&&role!=='OWNER')throw new Error('Sign-in returned an incomplete business profile.');
 const normalized=user?{...user,shopId:shop.id,role:user.role.toLowerCase() as User['role']}:{id:shop.id,shopId:shop.id,name:shop.ownerName,phone:shop.ownerPhone,role:'owner' as const,pin:'',isActive:true,createdAt:shop.createdAt};
 return {shop,user:normalized,subscription:subscription??null};
}
