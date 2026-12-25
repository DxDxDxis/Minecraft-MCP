import com.minecraftmcp.common.McpConfig;
import com.minecraftmcp.common.MotionCurve;
import java.nio.file.*;
import java.util.*;
public class MotionChecks {
 public static void main(String[] args) throws Exception {
   var test=Files.createTempDirectory(Path.of(args[0]),"migration-");
   var file=test.resolve("minecraft-mcp.properties");
   Files.writeString(file,"network.serverPort=19725\nnetwork.clientPort=19726\nsecurity.token=synthetic-test-value\npermissions.world=true\npermissions.command=false\nlimits.maxScanBlocks=87\nextension.test=preserved\n");
   McpConfig.load(test);var c=McpConfig.current();if(!c.token().equals("synthetic-test-value")||!c.world()||c.command()||c.serverPort()!=19725||c.clientPort()!=19726||c.maxScanBlocks()!=87||!c.options().equals(McpConfig.Options.DEFAULT))throw new AssertionError("migration");
   McpConfig.save(c);var persisted=new Properties();try(var in=Files.newBufferedReader(file)){persisted.load(in);}
   if(!"preserved".equals(persisted.getProperty("extension.test"))||!"true".equals(persisted.getProperty("motion.adaptive")))throw new AssertionError("extension keys or adaptive defaults");
   double[] t={0,100,200,365,700}, expected={.04,.453,.867,1.027,1.0};
   for(int i=0;i<t.length;i++){var r=MotionCurve.place(t[i],700,75);System.out.println(t[i]+" ms: "+r);if(Math.abs(r-expected[i])>.002)throw new AssertionError("spring");}
   for(int d=300;d<=1200;d+=5){double last=1; for(int i=-1;i<=d+1;i++){double cur=MotionCurve.remove(i,d);if(cur>last||cur<0)throw new AssertionError("shrink");last=cur;}if(last!=0||MotionCurve.place(d, d, 75)!=1)throw new AssertionError("end");}
   System.out.println("PASS migration, spring, shrink");
 }
}
